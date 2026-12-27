import { attemptDispatchSchema } from '../../contracts/schemas/attempt-dispatch.schema';
import { claimTimeoutMs, measurementTimeoutMs } from '../constants/aws.constants';
import type { AttemptMeasurementPayload } from '../contracts/payloads/attempt-measurement.payload';
import type { AttemptClaimResult } from '../contracts/results/attempt-claim.result';
import type { AwsAttemptEnvironment } from '../contracts/types/aws-attempt-environment.type';
import type { RuntimeEnvironment } from '../contracts/types/runtime-environment.type';

export class RunsClient {
  private readonly baseUrl: string;
  private readonly headers: Record<string, string>;

  constructor(settings: Pick<AwsAttemptEnvironment, 'RUNS_ORIGIN' | 'AWS_EXECUTOR_TOKEN'>) {
    this.baseUrl = settings.RUNS_ORIGIN + '/internal/v1/attempts';
    this.headers = { Authorization: 'Bearer ' + settings.AWS_EXECUTOR_TOKEN, 'Content-Type': 'application/json' };
  }

  async claim(attemptId: string, environment: RuntimeEnvironment): Promise<AttemptClaimResult> {
    const response = await this.post(attemptId, 'claim', { environment }, AbortSignal.timeout(claimTimeoutMs));

    if (response.status === 204) {
      return { claimed: false, cancelled: response.headers.get('X-Attempt-Cancelled') === 'true' };
    }

    if (!response.ok) {
      await response.body?.cancel();

      throw new Error('AWS attempt claim failed');
    }

    // Runs has consumed the claim even if its response is unreadable.
    const body: unknown = await response.json().catch(() => null);
    const parsed = attemptDispatchSchema.safeParse(body);

    if (!parsed.success || parsed.data.job.attempt_id !== attemptId) {
      return { claimed: true, dispatch: null };
    }

    return { claimed: true, dispatch: parsed.data };
  }

  async sendMeasurement(attemptId: string, measurement: AttemptMeasurementPayload, signal: AbortSignal): Promise<void> {
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(measurementTimeoutMs)]);
    const response = await this.post(attemptId, 'measurements', measurement, timeout);

    await response.body?.cancel();
  }

  private post(
    attemptId: string,
    action: 'claim' | 'measurements',
    body: object,
    signal: AbortSignal,
  ): Promise<Response> {
    return fetch(`${this.baseUrl}/${attemptId}/${action}`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify(body),
      signal,
      redirect: 'error',
    });
  }
}
