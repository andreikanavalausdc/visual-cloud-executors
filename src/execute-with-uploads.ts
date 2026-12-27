import type { CancellationConfig } from './cancellable-files';
import { AttemptCancelled, cancellableFiles } from './cancellable-files';
import type { AttemptDispatch } from './contracts/types/attempt-dispatch.type';
import type { AttemptResultV1 } from './contracts/types/attempt-result-v1.type';
import { executeAttempt } from './execute-attempt';
import type { UploadsConfig } from './uploads/contracts/uploads-config.interface';
import { FileTransferRejected } from './uploads/exceptions/file-transfer-rejected.exception';
import { mapFileTransferRejectedToAttemptResultV1 } from './uploads/helpers/map-file-transfer-rejected-to-attempt-result-v1.helper';
import { HttpAttemptFiles } from './uploads/http-attempt-files';

export async function executeWithUploads(
  config: UploadsConfig & CancellationConfig,
  dispatch: AttemptDispatch,
  observeCpuUsage?: (microseconds: number) => void,
): Promise<AttemptResultV1> {
  const files = new HttpAttemptFiles(config, dispatch.owner_id);
  const { job } = dispatch;

  try {
    const guarded = dispatch.cancellation ? cancellableFiles(files, config, job.attempt_id) : files;
    return await executeAttempt(job, guarded, observeCpuUsage);
  } catch (error) {
    if (error instanceof AttemptCancelled) {
      return { contract_version: job.contract_version, attempt_id: job.attempt_id, outcome: 'CANCELLED' };
    }
    if (!(error instanceof FileTransferRejected)) {
      throw error;
    }

    return mapFileTransferRejectedToAttemptResultV1(error, dispatch.job.attempt_id);
  }
}
