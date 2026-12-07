import type { AttemptJobV1, AttemptResultV1, UploadReferenceV1 } from './attempt-contract';
import { attemptJobV1Schema, uploadReferenceV1Schema } from './attempt-contract';
import { processCsv } from './csv/process-csv';

export interface AttemptFiles {
  readInput(input: UploadReferenceV1): Promise<Uint8Array>;
  registerOutput(attemptId: string, content: Uint8Array): Promise<UploadReferenceV1>;
}

function processMeasuredCsv(
  job: AttemptJobV1,
  input: Uint8Array,
  observeCpuUsage: (microseconds: number) => void,
): ReturnType<typeof processCsv> {
  const cpu = process.cpuUsage();
  try {
    return processCsv(job, input);
  } finally {
    const { user, system } = process.cpuUsage(cpu);
    observeCpuUsage(user + system);
  }
}

export async function executeCsvAttempt(
  payload: unknown,
  files: AttemptFiles,
  observeCpuUsage?: (microseconds: number) => void,
): Promise<AttemptResultV1> {
  const job = attemptJobV1Schema.parse(payload);
  const input = await files.readInput(job.input);
  const result = observeCpuUsage ? processMeasuredCsv(job, input, observeCpuUsage) : processCsv(job, input);

  if (result.outcome === 'FAILED') {
    return {
      contract_version: job.contract_version,
      attempt_id: job.attempt_id,
      outcome: result.outcome,
      error: result.error,
    };
  }

  const output = uploadReferenceV1Schema.parse(await files.registerOutput(job.attempt_id, result.content));
  return { contract_version: job.contract_version, attempt_id: job.attempt_id, outcome: result.outcome, output };
}
