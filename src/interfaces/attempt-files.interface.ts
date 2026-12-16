import type { UploadReferenceV1 } from '../contracts/types/upload-reference-v1.type';
import type { CsvDelimiter } from '../csv/contracts/types/csv-delimiter.type';

export interface AttemptFiles {
  readInput(input: UploadReferenceV1): Promise<Uint8Array>;
  registerOutput(attemptId: string, content: Uint8Array, delimiter?: CsvDelimiter): Promise<UploadReferenceV1>;
}
