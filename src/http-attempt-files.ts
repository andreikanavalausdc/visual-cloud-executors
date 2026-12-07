import { z } from 'zod';

import type { AttemptJobV1, AttemptResultV1, UploadReferenceV1 } from './attempt-contract';
import { attemptJobV1Schema, outputDelimiter, uploadReferenceV1Schema } from './attempt-contract';
import { executeCsvAttempt } from './execute-csv-attempt';

export const attemptDispatch = z.strictObject({ owner_id: z.uuid(), job: attemptJobV1Schema });

interface HttpAttemptFilesConfig {
  UPLOADS_ORIGIN: string;
  UPLOADS_INTERNAL_TOKEN: string;
}

const maxOutputBytes = 10 * 1024 * 1024;

class FileTransferRejected extends Error {
  constructor(
    readonly code: 'INPUT_UNAVAILABLE' | 'OUTPUT_INVALID',
    message: string,
  ) {
    super(message);
  }
}

export function executeWithUploads(
  config: HttpAttemptFilesConfig,
  ownerId: string,
  job: AttemptJobV1,
  observeCpuUsage?: (microseconds: number) => void,
): Promise<AttemptResultV1> {
  // Long CSV processing can outlive an idle Uploads socket before the next request.
  const headers = { Authorization: 'Bearer ' + config.UPLOADS_INTERNAL_TOKEN, Connection: 'close' };
  const uploadBase = config.UPLOADS_ORIGIN + '/internal/v1';
  return executeCsvAttempt(
    job,
    {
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
    },
    observeCpuUsage,
  ).catch((error: unknown) => {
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
