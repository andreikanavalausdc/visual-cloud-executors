import type { AttemptErrorV1 } from '../contracts/types/attempt-error-v1.type';
import type { CsvInputError } from '../csv/contracts/types/csv-input-error.type';

export function mapCsvInputErrorToAttemptErrorV1(error: CsvInputError): AttemptErrorV1 {
  const { code, message } = error;

  switch (code) {
    case 'INPUT_CSV_INVALID':
      return { code, message };
    case 'INPUT_COLUMN_MISSING':
    case 'INPUT_COLUMN_CONFLICT':
      return { code, message, column: error.column };
    case 'INPUT_NUMBER_INVALID':
      return { code, message, column: error.column, record_number: error.recordNumber };
  }
}
