import type { IncomingMessage } from 'node:http';

import { attemptDispatchSchema } from '../contracts/schemas/attempt-dispatch.schema';
import { maxJobBytes } from './constants/adapter.constants';
import type { ReadDispatchResult } from './contracts/results/read-dispatch.result';

export async function readDispatch(request: IncomingMessage): Promise<ReadDispatchResult> {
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
    const parsed = attemptDispatchSchema.safeParse(body);

    return parsed.success ? { status: 200, payload: parsed.data } : { status: 400 };
  } catch {
    return { status: 400 };
  }
}
