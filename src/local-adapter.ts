import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { createServer } from 'node:http';

import { executeWithUploads } from './execute-with-uploads';
import { headersTimeoutMs, requestTimeoutMs } from './local/constants/adapter.constants';
import type { AdapterEnvironment } from './local/contracts/types/adapter-environment.type';
import { readDispatch } from './local/read-dispatch';

export { adapterEnvironment } from './local/contracts/schemas/adapter-environment.schema';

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

    const result = await executeWithUploads({ ...config, environment: 'LOCAL' }, dispatchRequest.payload);

    response
      .writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      .end(JSON.stringify(result));
  }

  return createServer({ headersTimeout: headersTimeoutMs, requestTimeout: requestTimeoutMs }, (request, response) => {
    handle(request, response).catch(() => {
      response.writeHead(503, { Connection: 'close' }).end();
    });
  });
}
