import type { RuntimeEnvironment } from '../types/runtime-environment.type';

export interface AttemptMeasurementPayload {
  contract_version: 1;
  environment: RuntimeEnvironment;
  processing_ms: number;
  actual_cpu_microseconds?: number;
}
