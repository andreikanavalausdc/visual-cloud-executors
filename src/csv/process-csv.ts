import { CsvError, parse } from 'csv-parse/sync';

import { invalidHeaderMessage } from './constants/csv.constants';
import type { CsvProcessingResult } from './contracts/results/csv-processing.result';
import type { CsvInputError } from './contracts/types/csv-input-error.type';
import type { CsvOperation } from './contracts/types/csv-operation.type';
import { CsvBatchWriter } from './csv-batch-writer';
import { checkCsvHeader } from './helpers/check-csv-header.helper';
import { matchesCsvFilter } from './helpers/matches-csv-filter.helper';

export function processCsv(operation: CsvOperation, input: Uint8Array): CsvProcessingResult {
  let text: string;

  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(input);
  } catch {
    return invalidCsv('CSV must be valid UTF-8');
  }

  const delimiter = operation.code === 'export' ? operation.delimiter : operation.inputDelimiter;
  const writer = new CsvBatchWriter(delimiter);
  let recordNumber = 0;
  let filterColumn = -1;
  let failure: CsvInputError | null = null;

  function processRecord(record: string[]): null {
    recordNumber++;

    // Keep parsing after a data error so malformed CSV still takes precedence.
    if (failure) {
      return null;
    }

    if (recordNumber === 1) {
      failure = checkCsvHeader(operation, record);

      if (failure || operation.code === 'validate') {
        return null;
      }

      if (operation.code === 'filter') {
        filterColumn = record.indexOf(operation.column);
      }

      const header =
        operation.code === 'transform'
          ? record.map((column) => (column === operation.source ? operation.target : column))
          : record;

      writer.append(header);

      return null;
    }

    if (operation.code === 'filter') {
      const match = matchesCsvFilter(operation, record[filterColumn]?.trim() ?? '', recordNumber);

      if (match !== true) {
        failure = match || null;
        return null;
      }
    }

    if (operation.code !== 'validate') {
      writer.append(record);
    }

    return null;
  }

  try {
    parse(text, {
      delimiter: operation.inputDelimiter,
      record_delimiter: ['\r\n', '\n'],
      skip_empty_lines: true,
      on_record: processRecord,
    });
  } catch (error) {
    if (!(error instanceof CsvError)) {
      throw error;
    }

    return invalidCsv('CSV has malformed quotes or inconsistent record widths');
  }

  if (!recordNumber) {
    return invalidCsv(invalidHeaderMessage);
  }

  if (failure) {
    return { outcome: 'FAILED', error: failure };
  }

  const content = operation.code === 'validate' ? input : writer.finish();

  return { outcome: 'SUCCEEDED', content, delimiter };
}

function invalidCsv(message: string): CsvProcessingResult {
  return { outcome: 'FAILED', error: { code: 'INPUT_CSV_INVALID', message } };
}
