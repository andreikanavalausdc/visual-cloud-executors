import type { CsvDelimiter } from '../types/csv-delimiter.type';
import type { CsvInputError } from '../types/csv-input-error.type';

export type CsvProcessingResult =
  { outcome: 'SUCCEEDED'; content: Uint8Array; delimiter: CsvDelimiter } | { outcome: 'FAILED'; error: CsvInputError };
