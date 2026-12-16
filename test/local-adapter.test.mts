import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import { createServer } from 'node:http';
import type { TestContext } from 'node:test';
import { test } from 'node:test';

import executors from '../src/index.js';
import adapter from '../src/local-adapter.js';
import uploadsClient from '../src/uploads/http-attempt-files.js';
import { dispatch } from './fixtures/attempt-dispatch.mjs';

async function listen(t: TestContext, server: Server): Promise<string> {
  t.after(() => new Promise<void>((done) => server.close(() => done())));
  await new Promise<void>((ready, reject) => server.once('error', reject).listen(0, '127.0.0.1', ready));

  const address = server.address();
  assert.ok(address && typeof address === 'object');

  return 'http://127.0.0.1:' + address.port;
}

async function startAdapter(t: TestContext, uploadsOrigin?: string) {
  const token = randomBytes(32).toString('base64url');
  const server = adapter.createLocalAdapter(
    adapter.adapterEnvironment.parse({
      LOCAL_EXECUTOR_TOKEN: token,
      UPLOADS_INTERNAL_TOKEN: token,
      UPLOADS_ORIGIN: uploadsOrigin,
    }),
  );
  const origin = await listen(t, server);

  return { url: origin + '/internal/v1/attempts', headers: { Authorization: 'Bearer ' + token } };
}

await test('local adapter checks route, token, job schema and the 257 KiB boundary', async (t) => {
  const { url, headers } = await startAdapter(t);

  assert.equal((await fetch(url)).status, 404);
  assert.equal((await fetch(url, { method: 'POST' })).status, 401);

  for (const [body, expected] of [
    ['{}', 400],
    [' '.repeat(257 * 1024), 400],
    [' '.repeat(257 * 1024 + 1), 413],
  ] satisfies [string, number][]) {
    const response = await fetch(url, { method: 'POST', headers, body });

    await response.body?.cancel();
    assert.equal(response.status, expected);
  }
});

await test('local delivery separates rejected files from transient Uploads errors', async (t) => {
  let readStatus = 200;
  let writeStatus = 200;
  let writes = 0;
  const uploads = createServer((request, response) => {
    if (request.method === 'GET') {
      response.writeHead(readStatus).end('item,price\nA,5\n');
      return;
    }

    writes++;
    request.resume();
    response.writeHead(writeStatus).end();
  });
  const { url, headers } = await startAdapter(t, await listen(t, uploads));

  for (const [read, write, code] of [
    [404, 200, 'INPUT_UNAVAILABLE'],
    [410, 200, 'INPUT_UNAVAILABLE'],
    [503, 200, null],
    [200, 413, 'OUTPUT_INVALID'],
    [200, 422, 'OUTPUT_INVALID'],
    [200, 503, null],
  ] satisfies [number, number, string | null][]) {
    readStatus = read;
    writeStatus = write;
    writes = 0;

    const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(dispatch) });

    assert.equal(writes, read === 200 ? 1 : 0);

    if (!code) {
      assert.equal(response.status, 503);
      await response.body?.cancel();
      continue;
    }

    assert.equal(response.status, 200);
    const result = executors.attemptResultV1Schema.parse(await response.json());

    assert.equal(result.outcome, 'FAILED');
    assert.equal(result.attempt_id, dispatch.job.attempt_id);
    assert.equal(result.error.code, code);
  }
});

await test('Uploads receives the delimiter used by the CSV writer', async (t) => {
  const chunks: Buffer[] = [];
  const uploads = createServer((request, response) => {
    if (request.method === 'GET') {
      response.end('item,price\nA,5\n');
      return;
    }

    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => response.end(JSON.stringify({ upload_id: dispatch.job.attempt_id })));
  });
  const { url, headers } = await startAdapter(t, await listen(t, uploads));
  const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(dispatch) });
  const result = executors.attemptResultV1Schema.parse(await response.json());

  assert.equal(result.outcome, 'SUCCEEDED');
  const multipart = Buffer.concat(chunks).toString();

  assert.ok(multipart.includes('name="delimiter"\r\n\r\n;\r\n'));
  assert.ok(multipart.includes('item;price\nA;5\n'));
});

await test('Uploads rejects output above 10 MiB before opening a request', async (t) => {
  const files = new uploadsClient.HttpAttemptFiles(
    { UPLOADS_ORIGIN: 'http://127.0.0.1:3003', UPLOADS_INTERNAL_TOKEN: randomBytes(32).toString('base64url') },
    dispatch.owner_id,
  );
  const request = t.mock.method(globalThis, 'fetch', () => Promise.reject(new Error('Unexpected upload')));
  const content = new Uint8Array(10 * 1024 * 1024 + 1);

  await assert.rejects(files.registerOutput(dispatch.job.attempt_id, content, ';'), { code: 'OUTPUT_INVALID' });
  assert.equal(request.mock.callCount(), 0);
});
