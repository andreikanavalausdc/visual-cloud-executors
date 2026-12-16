import { decimal } from '../constants/csv.constants';
import type { CsvInputError } from '../contracts/types/csv-input-error.type';
import type { CsvOperation } from '../contracts/types/csv-operation.type';

export function matchesCsvFilter(
  operation: Extract<CsvOperation, { code: 'filter' }>,
  cell: string,
  recordNumber: number,
): boolean | CsvInputError {
  const value = Number(cell);

  if (!decimal.test(cell) || !Number.isFinite(value)) {
    return {
      code: 'INPUT_NUMBER_INVALID',
      message: 'Filter column must contain a finite decimal number',
      column: operation.column,
      recordNumber,
    };
  }

  switch (operation.operator) {
    case 'GT':
      return value > operation.value;
    case 'LT':
      return value < operation.value;
    case 'EQ':
      return value === operation.value;
  }
}
