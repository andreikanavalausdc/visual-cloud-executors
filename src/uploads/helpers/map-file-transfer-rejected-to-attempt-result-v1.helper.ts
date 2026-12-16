import type { AttemptResultV1 } from '../../contracts/types/attempt-result-v1.type';
import type { FileTransferRejected } from '../exceptions/file-transfer-rejected.exception';

export function mapFileTransferRejectedToAttemptResultV1(
  error: FileTransferRejected,
  attemptId: string,
): AttemptResultV1 {
  return {
    contract_version: 1,
    attempt_id: attemptId,
    outcome: 'FAILED',
    error: { code: error.code, message: error.message },
  };
}
