import type { AttemptJobV1 } from '../contracts/types/attempt-job-v1.type';
import type { CsvOperation } from '../csv/contracts/types/csv-operation.type';

export function mapAttemptJobToCsvOperation(job: Extract<AttemptJobV1, { input_kind: 'CSV' }>): CsvOperation {
  const inputDelimiter = job.input_delimiter ?? ',';

  switch (job.operation_code) {
    case 'validate':
      return { code: 'validate', inputDelimiter, requiredColumns: job.parameters.required_columns };
    case 'filter': {
      const { column, operator, value } = job.parameters;

      return { code: 'filter', inputDelimiter, column, operator, value };
    }
    case 'transform':
      return { code: 'transform', inputDelimiter, source: job.parameters.source, target: job.parameters.target };
    case 'export':
      return { code: 'export', inputDelimiter, delimiter: job.parameters.delimiter };
  }
}
