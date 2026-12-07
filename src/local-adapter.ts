import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { createServer } from 'node:http';

import { z } from 'zod';

import { attemptDispatch, executeWithUploads } from './http-attempt-files';

const loopbackOrigin = z.url().refine((value) => {
  const url = new URL(value);
  return value === url.origin && url.protocol === 'http:' && url.hostname === '127.0.0.1';
});
const serviceToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const adapterEnvironment = z.object({
  LOCAL_EXECUTOR_PORT: z.coerce.number().int().min(1).max(65535).default(3005),
  LOCAL_EXECUTOR_TOKEN: serviceToken,
  UPLOADS_ORIGIN: loopbackOrigin.default('http://127.0.0.1:3003'),
  UPLOADS_INTERNAL_TOKEN: serviceToken,
});
type AdapterEnvironment = z.infer<typeof adapterEnvironment>;

// Workflows accepts a 256 KiB JSON request. Reserve 1 KiB for the dispatch envelope.
const maxJobBytes = 257 * 1024;
type DispatchRequest = { status: 200; payload: z.infer<typeof attemptDispatch> } | { status: 400 | 413 };

async function readDispatch(request: IncomingMessage): Promise<DispatchRequest> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    if (!Buffer.isBuffer(chunk)) {
      return { status: 400 };
    }
    size += chunk.length;
    if (size > maxJobBytes) {
      return { status: 413 };
    }
    chunks.push(chunk);
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf-8'));
    const parsed = attemptDispatch.safeParse(body);
    return parsed.success ? { status: 200, payload: parsed.data } : { status: 400 };
  } catch {
    return { status: 400 };
  }
}

export function createLocalAdapter(config: AdapterEnvironment): Server {
  const expected = Buffer.from('Bearer ' + config.LOCAL_EXECUTOR_TOKEN);
  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.method !== 'POST' || request.url !== '/internal/v1/attempts') {
      response.writeHead(404).end();
      return;
    }
    const header = Buffer.from(request.headers.authorization ?? '');
    if (header.length !== expected.length || !timingSafeEqual(header, expected)) {
      response.writeHead(401).end();
      return;
    }
    const dispatchRequest = await readDispatch(request);
    if (dispatchRequest.status !== 200) {
      response.writeHead(dispatchRequest.status, { Connection: 'close' }).end();
      return;
    }
    const { payload } = dispatchRequest;
    const result = await executeWithUploads(config, payload.owner_id, payload.job);
    response
      .writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      .end(JSON.stringify(result));
  }

  return createServer({ headersTimeout: 5000, requestTimeout: 10000 }, (request, response) => {
    handle(request, response).catch(() => {
      response.writeHead(503, { Connection: 'close' }).end();
    });
  });
}
