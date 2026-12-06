import { CsvError, parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';

import type { AttemptJobV1, CsvInputError } from '../attempt-contract';
import { outputDelimiter } from '../attempt-contract';

type CsvProcessingResult = { outcome: 'SUCCEEDED'; content: Uint8Array } | { outcome: 'FAILED'; error: CsvInputError };
type FilterParameters = Extract<AttemptJobV1, { operation_code: 'filter' }>['parameters'];

const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function invalidCsv(message: string): CsvProcessingResult {
  return { outcome: 'FAILED', error: { code: 'INPUT_CSV_INVALID', message } };
}

function matchesFilter(value: number, parameters: FilterParameters): boolean {
  switch (parameters.operator) {
    case 'GT':
      return value > parameters.value;
    case 'LT':
      return value < parameters.value;
    case 'EQ':
      return value === parameters.value;
  }
}

function requiredColumns(job: AttemptJobV1): string[] {
  switch (job.operation_code) {
    case 'validate':
      return job.parameters.required_columns;
    case 'filter':
      return [job.parameters.column];
    case 'transform':
      return [job.parameters.source];
    case 'export':
      return [];
  }
}

function encodeCsv(job: AttemptJobV1, records: string[][]): CsvProcessingResult {
  const csv = stringify(records, {
    delimiter: outputDelimiter(job),
    record_delimiter: '\n',
    quoted_empty: true,
    quoted_match: /\r/,
  });
  return { outcome: 'SUCCEEDED', content: new TextEncoder().encode(csv) };
}

export function processCsv(job: AttemptJobV1, input: Uint8Array): CsvProcessingResult {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(input);
  } catch {
    return invalidCsv('CSV must be valid UTF-8');
  }

  let records: string[][];
  try {
    records = parse(text, {
      delimiter: job.input_delimiter ?? ',',
      record_delimiter: ['\r\n', '\n'],
      skip_empty_lines: true,
    });
  } catch (error) {
    if (!(error instanceof CsvError)) {
      throw error;
    }
    return invalidCsv('CSV has malformed quotes or inconsistent record widths');
  }

  const [header, ...rows] = records;
  if (!header || header.includes('') || new Set(header).size !== header.length) {
    return invalidCsv('CSV must have a header with non-empty, unique column names');
  }

  const missingColumn = requiredColumns(job).find((column) => !header.includes(column));
  if (missingColumn !== undefined) {
    return {
      outcome: 'FAILED',
      error: { code: 'INPUT_COLUMN_MISSING', message: 'Required column is missing', column: missingColumn },
    };
  }

  if (job.operation_code === 'validate') {
    return { outcome: 'SUCCEEDED', content: input };
  }
  if (job.operation_code === 'export') {
    return encodeCsv(job, records);
  }
  if (job.operation_code === 'transform') {
    const { source, target } = job.parameters;
    if (header.includes(target)) {
      return {
        outcome: 'FAILED',
        error: { code: 'INPUT_COLUMN_CONFLICT', message: 'Target column already exists', column: target },
      };
    }
    return encodeCsv(job, [header.map((column) => (column === source ? target : column)), ...rows]);
  }

  const columnIndex = header.indexOf(job.parameters.column);
  const output = [header];
  for (const [index, row] of rows.entries()) {
    const cell = row[columnIndex]?.trim() ?? '';
    const value = Number(cell);
    if (!decimal.test(cell) || !Number.isFinite(value)) {
      return {
        outcome: 'FAILED',
        error: {
          code: 'INPUT_NUMBER_INVALID',
          message: 'Filter column must contain a finite decimal number',
          column: job.parameters.column,
          record_number: index + 2,
        },
      };
    }
    if (matchesFilter(value, job.parameters)) {
      output.push(row);
    }
  }

  return encodeCsv(job, output);
}
