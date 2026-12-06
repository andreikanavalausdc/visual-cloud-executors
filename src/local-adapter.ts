import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { createServer } from 'node:http';

import { z } from 'zod';

import type { AttemptJobV1, AttemptResultV1, UploadReferenceV1 } from './attempt-contract';
import { attemptJobV1Schema, outputDelimiter, uploadReferenceV1Schema } from './attempt-contract';
import { executeCsvAttempt } from './execute-csv-attempt';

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

const dispatch = z.strictObject({ owner_id: z.uuid(), job: attemptJobV1Schema });
// Workflows accepts a 256 KiB JSON request. Reserve 1 KiB for the dispatch envelope.
const maxJobBytes = 257 * 1024;
const maxOutputBytes = 10 * 1024 * 1024;

type DispatchRequest = { status: 200; payload: z.infer<typeof dispatch> } | { status: 400 | 413 };

class FileTransferRejected extends Error {
  constructor(
    readonly code: 'INPUT_UNAVAILABLE' | 'OUTPUT_INVALID',
    message: string,
  ) {
    super(message);
  }
}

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
    const parsed = dispatch.safeParse(body);
    return parsed.success ? { status: 200, payload: parsed.data } : { status: 400 };
  } catch {
    return { status: 400 };
  }
}

async function execute(config: AdapterEnvironment, ownerId: string, job: AttemptJobV1): Promise<AttemptResultV1> {
  const headers = { Authorization: 'Bearer ' + config.UPLOADS_INTERNAL_TOKEN };
  const uploadBase = config.UPLOADS_ORIGIN + '/internal/v1';
  return executeCsvAttempt(job, {
    async readInput(input: UploadReferenceV1): Promise<Uint8Array> {
      const response = await fetch(uploadBase + '/uploads/' + input.upload_id + '?owner_id=' + ownerId, {
        headers,
        signal: AbortSignal.timeout(4000),
        redirect: 'error',
      });
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 404 || response.status === 410) {
          throw new FileTransferRejected('INPUT_UNAVAILABLE', 'Attempt input is unavailable');
        }
        throw new Error('Attempt input could not be read');
      }
      return new Uint8Array(await response.arrayBuffer());
    },
    async registerOutput(attemptId: string, content: Uint8Array): Promise<UploadReferenceV1> {
      if (content.byteLength > maxOutputBytes) {
        throw new FileTransferRejected('OUTPUT_INVALID', 'CSV output exceeds 10 MiB');
      }
      const body = new FormData();
      body.set('owner_id', ownerId);
      body.set('delimiter', outputDelimiter(job));
      body.set('file', new Blob([Buffer.from(content)], { type: 'text/csv' }), 'output.csv');
      const response = await fetch(uploadBase + '/attempts/' + attemptId + '/output', {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(5000),
        redirect: 'error',
      });
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 413 || response.status === 422) {
          throw new FileTransferRejected('OUTPUT_INVALID', 'CSV output was rejected by Uploads');
        }
        throw new Error('Attempt output could not be registered');
      }
      return uploadReferenceV1Schema.parse(await response.json());
    },
  }).catch((error: unknown) => {
    if (!(error instanceof FileTransferRejected)) {
      throw error;
    }
    return {
      contract_version: 1,
      attempt_id: job.attempt_id,
      outcome: 'FAILED',
      error: { code: error.code, message: error.message },
    };
  });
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
    const result = await execute(config, payload.owner_id, payload.job);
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
