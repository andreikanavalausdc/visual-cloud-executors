import { invalidHeaderMessage } from '../constants/csv.constants';
import type { CsvInputError } from '../contracts/types/csv-input-error.type';
import type { CsvOperation } from '../contracts/types/csv-operation.type';

function requiredColumns(operation: CsvOperation): string[] {
  switch (operation.code) {
    case 'validate':
      return operation.requiredColumns;
    case 'filter':
      return [operation.column];
    case 'transform':
      return [operation.source];
    case 'export':
      return [];
  }
}

export function checkCsvHeader(operation: CsvOperation, header: string[]): CsvInputError | null {
  if (header.includes('') || new Set(header).size !== header.length) {
    return { code: 'INPUT_CSV_INVALID', message: invalidHeaderMessage };
  }

  const missingColumn = requiredColumns(operation).find((column) => !header.includes(column));

  if (missingColumn !== undefined) {
    return { code: 'INPUT_COLUMN_MISSING', message: 'Required column is missing', column: missingColumn };
  }

  if (operation.code === 'transform' && header.includes(operation.target)) {
    return { code: 'INPUT_COLUMN_CONFLICT', message: 'Target column already exists', column: operation.target };
  }

  return null;
}
