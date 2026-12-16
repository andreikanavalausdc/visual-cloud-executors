import type { CsvDelimiter } from './csv-delimiter.type';

export type CsvOperation = { inputDelimiter: CsvDelimiter } & (
  | { code: 'validate'; requiredColumns: string[] }
  | { code: 'filter'; column: string; operator: 'GT' | 'LT' | 'EQ'; value: number }
  | { code: 'transform'; source: string; target: string }
  | { code: 'export'; delimiter: CsvDelimiter }
);
