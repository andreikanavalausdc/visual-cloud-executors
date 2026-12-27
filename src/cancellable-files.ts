import { z } from 'zod';

import type { RuntimeEnvironment } from './aws/contracts/types/runtime-environment.type';
import type { AttemptFiles } from './interfaces/attempt-files.interface';

export type CancellationConfig = { RUNS_ORIGIN: string } & (
  | { environment: 'LOCAL'; LOCAL_EXECUTOR_TOKEN: string }
  | { environment: RuntimeEnvironment; AWS_EXECUTOR_TOKEN: string }
);

const cancellationResponse = z.strictObject({ cancel_requested: z.boolean() });
const checkpointTimeoutMs = 2000;

export class AttemptCancelled extends Error {}

export function cancellableFiles(files: AttemptFiles, config: CancellationConfig, attemptId: string): AttemptFiles {
  const token = config.environment === 'LOCAL' ? config.LOCAL_EXECUTOR_TOKEN : config.AWS_EXECUTOR_TOKEN;
  const url = `${config.RUNS_ORIGIN}/internal/v1/attempts/${attemptId}/cancellation`;

  async function checkpoint(): Promise<void> {
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ environment: config.environment }),
      signal: AbortSignal.timeout(checkpointTimeoutMs),
      redirect: 'error',
    });
    if (response.status !== 200) {
      await response.body?.cancel();
      throw new Error('Attempt cancellation check failed');
    }
    if (cancellationResponse.parse(await response.json()).cancel_requested) {
      throw new AttemptCancelled();
    }
  }

  return {
    async readInput(input) {
      await checkpoint();
      const bytes = await files.readInput(input);
      await checkpoint();
      return bytes;
    },
    async registerOutput(id, content, format) {
      await checkpoint();
      // Once publication starts, Runs must see the actual result even if cancellation arrives.
      return files.registerOutput(id, content, format);
    },
  };
}
