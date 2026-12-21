import { csvAttemptJobV1Schema } from './contracts/schemas/csv-attempt-job-v1.schema';
import { uploadReferenceV1Schema } from './contracts/schemas/upload-reference-v1.schema';
import type { AttemptResultV1 } from './contracts/types/attempt-result-v1.type';
import { processCsv } from './csv/process-csv';
import { mapAttemptJobToCsvOperation } from './helpers/map-attempt-job-to-csv-operation.helper';
import { mapCsvInputErrorToAttemptErrorV1 } from './helpers/map-csv-input-error-to-attempt-error-v1.helper';
import type { AttemptFiles } from './interfaces/attempt-files.interface';
import { measureCpuUsage } from './utils/measure-cpu-usage.util';

export async function executeCsvAttempt(
  payload: unknown,
  files: AttemptFiles,
  observeCpuUsage?: (microseconds: number) => void,
): Promise<AttemptResultV1> {
  const job = csvAttemptJobV1Schema.parse(payload);
  const operation = mapAttemptJobToCsvOperation(job);
  const input = await files.readInput(job.input);
  const result = await measureCpuUsage(() => processCsv(operation, input), observeCpuUsage);

  if (result.outcome === 'FAILED') {
    return {
      contract_version: job.contract_version,
      attempt_id: job.attempt_id,
      outcome: result.outcome,
      error: mapCsvInputErrorToAttemptErrorV1(result.error),
    };
  }

  const output = await files.registerOutput(job.attempt_id, result.content, result.delimiter);

  return {
    contract_version: job.contract_version,
    attempt_id: job.attempt_id,
    outcome: result.outcome,
    output: uploadReferenceV1Schema.parse(output),
  };
}
