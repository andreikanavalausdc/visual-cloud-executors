import type { AttemptDispatch } from './contracts/types/attempt-dispatch.type';
import type { AttemptResultV1 } from './contracts/types/attempt-result-v1.type';
import { executeCsvAttempt } from './execute-csv-attempt';
import type { UploadsConfig } from './uploads/contracts/uploads-config.interface';
import { FileTransferRejected } from './uploads/exceptions/file-transfer-rejected.exception';
import { mapFileTransferRejectedToAttemptResultV1 } from './uploads/helpers/map-file-transfer-rejected-to-attempt-result-v1.helper';
import { HttpAttemptFiles } from './uploads/http-attempt-files';

export async function executeWithUploads(
  config: UploadsConfig,
  dispatch: AttemptDispatch,
  observeCpuUsage?: (microseconds: number) => void,
): Promise<AttemptResultV1> {
  const files = new HttpAttemptFiles(config, dispatch.owner_id);

  try {
    return await executeCsvAttempt(dispatch.job, files, observeCpuUsage);
  } catch (error) {
    if (!(error instanceof FileTransferRejected)) {
      throw error;
    }

    return mapFileTransferRejectedToAttemptResultV1(error, dispatch.job.attempt_id);
  }
}
