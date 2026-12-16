export type CsvInputError =
  | { code: 'INPUT_CSV_INVALID'; message: string }
  | { code: 'INPUT_COLUMN_MISSING'; message: string; column: string }
  | { code: 'INPUT_COLUMN_CONFLICT'; message: string; column: string }
  | { code: 'INPUT_NUMBER_INVALID'; message: string; column: string; recordNumber: number };
