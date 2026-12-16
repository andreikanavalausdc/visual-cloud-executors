import { performance } from 'node:perf_hooks';

import type { RunsClient } from '../clients/runs.client';
import type { AttemptMeasurementPayload } from '../contracts/payloads/attempt-measurement.payload';
import type { RuntimeEnvironment } from '../contracts/types/runtime-environment.type';

export class AttemptTelemetry {
  private processingMs?: number;
  private actualCpuMicroseconds?: number;

  constructor(
    private readonly attemptId: string,
    private readonly environment: RuntimeEnvironment,
  ) {}

  logClaim(providerRequestId?: string): void {
    console.info(
      JSON.stringify({
        event: 'attempt_claimed',
        attempt_id: this.attemptId,
        environment: this.environment,
        request_id: providerRequestId,
      }),
    );
  }

  async measure<T>(execute: (observe: (microseconds: number) => void) => Promise<T>): Promise<T> {
    const started = performance.now();

    try {
      return await execute((microseconds) => {
        this.actualCpuMicroseconds = microseconds;
      });
    } finally {
      this.processingMs = Math.ceil(performance.now() - started);
    }
  }

  async reportDuring(confirmation: Promise<void>, runs: RunsClient): Promise<void> {
    const controller = new AbortController();

    try {
      if (this.processingMs !== undefined) {
        const measurement: AttemptMeasurementPayload = {
          contract_version: 1,
          environment: this.environment,
          processing_ms: this.processingMs,
          actual_cpu_microseconds: this.actualCpuMicroseconds,
        };

        // Preserve the observation even when the callback interrupts delivery.
        console.info(JSON.stringify({ event: 'attempt_measurement', attempt_id: this.attemptId, measurement }));
        void runs.sendMeasurement(this.attemptId, measurement, controller.signal).catch(() => undefined);
      }

      await confirmation;
    } finally {
      controller.abort();
    }
  }
}
