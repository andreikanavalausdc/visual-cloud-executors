import type { UploadReferenceV1 } from '../contracts/types/upload-reference-v1.type';
import type { CsvDelimiter } from '../csv/contracts/types/csv-delimiter.type';

export type OutputFormat = CsvDelimiter | 'PNG' | 'JPEG';
export interface AttemptFiles {
  readInput(input: UploadReferenceV1): Promise<Uint8Array>;
  registerOutput(attemptId: string, content: Uint8Array, format?: OutputFormat): Promise<UploadReferenceV1>;
}
