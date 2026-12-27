import type { AttemptResultV1 } from '../contracts/types/attempt-result-v1.type';
import { executeWithUploads } from '../execute-with-uploads';
import { RunsClient } from './clients/runs.client';
import { StepFunctionsClient } from './clients/step-functions.client';
import { attemptMessageSchema } from './contracts/schemas/attempt-message.schema';
import type { AwsAttemptEnvironment } from './contracts/types/aws-attempt-environment.type';
import type { RuntimeEnvironment } from './contracts/types/runtime-environment.type';
import { AttemptTelemetry } from './telemetry/attempt-telemetry';

export { awsAttemptEnvironment } from './contracts/schemas/aws-attempt-environment.schema';

export async function executeAwsAttempt(
  settings: AwsAttemptEnvironment,
  environment: RuntimeEnvironment,
  payload: unknown,
  providerRequestId?: string,
): Promise<void> {
  const { attempt_id: attemptId, task_token: taskToken } = attemptMessageSchema.parse(payload);
  const task = new StepFunctionsClient(taskToken);

  if (!(await task.heartbeat())) {
    return;
  }

  const runs = new RunsClient(settings);
  const claim = await runs.claim(attemptId, environment);

  if (!claim.claimed) {
    // A plain 204 can be a duplicate delivery. Only the original runtime owns its callback.
    if (claim.cancelled) {
      await task.complete({ contract_version: 1, attempt_id: attemptId, outcome: 'CANCELLED' });
    }
    return;
  }

  const telemetry = new AttemptTelemetry(attemptId, environment);
  telemetry.logClaim(providerRequestId);

  const { dispatch } = claim;
  let result: AttemptResultV1 | null = null;

  if (dispatch) {
    // Runs can recover a committed output if the registration response was lost.
    result = await telemetry
      .measure((observe) => executeWithUploads({ ...settings, environment }, dispatch, observe))
      .catch(() => null);
  }

  await telemetry.reportDuring(task.complete(result), runs);
}
