import { uploadReferenceV1Schema } from './contracts/schemas/upload-reference-v1.schema';
import type { AttemptJobV1 } from './contracts/types/attempt-job-v1.type';
import type { AttemptResultV1 } from './contracts/types/attempt-result-v1.type';
import { executeCsvAttempt } from './execute-csv-attempt';
import type { AttemptFiles } from './interfaces/attempt-files.interface';
import { measureCpuUsage } from './utils/measure-cpu-usage.util';

export async function executeAttempt(
  job: AttemptJobV1,
  files: AttemptFiles,
  observe?: (microseconds: number) => void,
): Promise<AttemptResultV1> {
  if (job.input_kind === 'CSV') return executeCsvAttempt(job, files, observe);
  const input = await files.readInput(job.input);
  const { processImage } = await import('./image/process-image.js');
  const result = await measureCpuUsage(() => processImage(job, input), observe);
  const envelope = { contract_version: job.contract_version, attempt_id: job.attempt_id };
  if (result.outcome === 'FAILED') return { ...envelope, outcome: 'FAILED', error: result.error };
  const output = await files.registerOutput(job.attempt_id, result.content, result.format);
  return { ...envelope, outcome: 'SUCCEEDED', output: uploadReferenceV1Schema.parse(output) };
}
