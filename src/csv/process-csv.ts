import { CsvError, parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';

import type { AttemptJobV1, CsvInputError } from '../attempt-contract';
import { outputDelimiter } from '../attempt-contract';

type CsvProcessingResult = { outcome: 'SUCCEEDED'; content: Uint8Array } | { outcome: 'FAILED'; error: CsvInputError };
type FilterParameters = Extract<AttemptJobV1, { operation_code: 'filter' }>['parameters'];

const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const maxBatchSize = 16 * 1024;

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

function checkHeader(job: AttemptJobV1, header: string[]): CsvInputError | null {
  if (header.includes('') || new Set(header).size !== header.length) {
    return { code: 'INPUT_CSV_INVALID', message: 'CSV must have a header with non-empty, unique column names' };
  }
  const missingColumn = requiredColumns(job).find((column) => !header.includes(column));
  if (missingColumn !== undefined) {
    return { code: 'INPUT_COLUMN_MISSING', message: 'Required column is missing', column: missingColumn };
  }
  if (job.operation_code === 'transform' && header.includes(job.parameters.target)) {
    return { code: 'INPUT_COLUMN_CONFLICT', message: 'Target column already exists', column: job.parameters.target };
  }
  return null;
}

export function processCsv(job: AttemptJobV1, input: Uint8Array): CsvProcessingResult {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(input);
  } catch {
    return invalidCsv('CSV must be valid UTF-8');
  }

  let recordNumber = 0;
  let filterColumn = -1;
  let failure: CsvInputError | null = null;
  const chunks: Buffer[] = [];
  const batch: string[][] = [];
  let batchSize = 0;
  const delimiter = outputDelimiter(job);

  function flushBatch(): void {
    if (batch.length === 0) {
      return;
    }
    const csv = stringify(batch, { delimiter, record_delimiter: '\n', quoted_empty: true, quoted_match: /\r/ });
    chunks.push(Buffer.from(csv));
    batch.length = 0;
    batchSize = 0;
  }

  function append(record: string[]): void {
    batch.push(record);
    batchSize += record.reduce((size, field) => size + field.length + 1, 1);
    if (batchSize >= maxBatchSize) {
      flushBatch();
    }
  }

  try {
    parse(text, {
      delimiter: job.input_delimiter ?? ',',
      record_delimiter: ['\r\n', '\n'],
      skip_empty_lines: true,
      on_record: (record: string[]) => {
        recordNumber++;
        if (failure) {
          // Keep parsing to detect structural errors anywhere in the input.
          return null;
        }
        if (recordNumber === 1) {
          failure = checkHeader(job, record);
          if (!failure && job.operation_code !== 'validate') {
            if (job.operation_code === 'filter') {
              filterColumn = record.indexOf(job.parameters.column);
            }
            if (job.operation_code === 'transform') {
              const { source, target } = job.parameters;
              record = record.map((column) => (column === source ? target : column));
            }
            append(record);
          }
          return null;
        }
        if (job.operation_code === 'filter') {
          const cell = record[filterColumn]?.trim() ?? '';
          const value = Number(cell);
          if (!decimal.test(cell) || !Number.isFinite(value)) {
            failure = {
              code: 'INPUT_NUMBER_INVALID',
              message: 'Filter column must contain a finite decimal number',
              column: job.parameters.column,
              record_number: recordNumber,
            };
            return null;
          }
          if (!matchesFilter(value, job.parameters)) {
            return null;
          }
        }
        if (job.operation_code !== 'validate') {
          append(record);
        }
        return null;
      },
    });
  } catch (error) {
    if (!(error instanceof CsvError)) {
      throw error;
    }
    return invalidCsv('CSV has malformed quotes or inconsistent record widths');
  }

  if (recordNumber === 0) {
    return invalidCsv('CSV must have a header with non-empty, unique column names');
  }
  if (failure) {
    return { outcome: 'FAILED', error: failure };
  }
  if (job.operation_code === 'validate') {
    return { outcome: 'SUCCEEDED', content: input };
  }

  flushBatch();
  return { outcome: 'SUCCEEDED', content: Buffer.concat(chunks) };
}
