import { performance } from 'node:perf_hooks';

import {
  InvalidToken,
  SendTaskFailureCommand,
  SendTaskHeartbeatCommand,
  SendTaskSuccessCommand,
  SFNClient,
  TaskDoesNotExist,
  TaskTimedOut,
} from '@aws-sdk/client-sfn';
import { z } from 'zod';

import { attemptDispatch, executeWithUploads } from '../http-attempt-files';

const httpsOrigin = z.url({ protocol: /^https$/ }).refine((value) => new URL(value).origin === value);
const serviceToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const awsAttemptEnvironment = z.object({
  RUNS_ORIGIN: httpsOrigin,
  AWS_EXECUTOR_TOKEN: serviceToken,
  UPLOADS_ORIGIN: httpsOrigin,
  UPLOADS_INTERNAL_TOKEN: serviceToken,
});
type AwsAttemptEnvironment = z.infer<typeof awsAttemptEnvironment>;

const attemptMessage = z.strictObject({
  attempt_id: z.uuid(),
  task_token: z.string().min(1).max(2048),
});

type RuntimeEnvironment = 'LAMBDA' | 'WORKER' | 'FARGATE';
const stepFunctions = new SFNClient({});

function isClosedTask(error: unknown): boolean {
  return error instanceof TaskTimedOut || error instanceof TaskDoesNotExist || error instanceof InvalidToken;
}

export async function executeAwsAttempt(
  settings: AwsAttemptEnvironment,
  environment: RuntimeEnvironment,
  payload: unknown,
  providerRequestId?: string,
): Promise<void> {
  const { attempt_id: attemptId, task_token: taskToken } = attemptMessage.parse(payload);
  try {
    await stepFunctions.send(new SendTaskHeartbeatCommand({ taskToken }), {
      abortSignal: AbortSignal.timeout(4500),
    });
  } catch (error) {
    if (isClosedTask(error)) {
      return;
    }
    throw error;
  }

  const attemptUrl = settings.RUNS_ORIGIN + '/internal/v1/attempts/' + attemptId;
  const headers = { Authorization: 'Bearer ' + settings.AWS_EXECUTOR_TOKEN, 'Content-Type': 'application/json' };
  const response = await fetch(attemptUrl + '/claim', {
    method: 'POST',
    headers,
    body: JSON.stringify({ environment }),
    signal: AbortSignal.timeout(4000),
    redirect: 'error',
  });
  if (response.status === 204) {
    return;
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('AWS attempt claim failed');
  }

  const observation: { processingMs?: number; actualCpuMicroseconds?: number } = {};
  console.info(
    JSON.stringify({ event: 'attempt_claimed', attempt_id: attemptId, environment, request_id: providerRequestId }),
  );
  // A claim is consumed once. If output registration committed before an error, Runs can recover it from Uploads.
  const result = await (async () => {
    try {
      const { owner_id: ownerId, job } = attemptDispatch.parse(await response.json());
      if (job.attempt_id !== attemptId) {
        throw new Error('Unexpected claimed attempt');
      }
      const started = performance.now();
      try {
        return await executeWithUploads(settings, ownerId, job, (microseconds) => {
          observation.actualCpuMicroseconds = microseconds;
        });
      } finally {
        observation.processingMs = Math.ceil(performance.now() - started);
      }
    } catch {
      return null;
    }
  })();

  const telemetry = new AbortController();
  try {
    const options = { abortSignal: AbortSignal.timeout(4500) };
    const confirmation = result
      ? stepFunctions.send(new SendTaskSuccessCommand({ taskToken, output: JSON.stringify(result) }), options)
      : stepFunctions.send(new SendTaskFailureCommand({ taskToken, error: 'ExecutorFailed' }), options);
    if (observation.processingMs !== undefined) {
      const measurement = {
        contract_version: 1,
        environment,
        processing_ms: observation.processingMs,
        actual_cpu_microseconds: observation.actualCpuMicroseconds,
      };
      // The structured log keeps the observation available after an interrupted HTTP send.
      console.info(JSON.stringify({ event: 'attempt_measurement', attempt_id: attemptId, measurement }));
      void fetch(attemptUrl + '/measurements', {
        method: 'POST',
        headers,
        body: JSON.stringify(measurement),
        signal: AbortSignal.any([telemetry.signal, AbortSignal.timeout(2000)]),
        redirect: 'error',
      })
        .then((receipt) => receipt.body?.cancel())
        .catch(() => undefined);
    }
    await confirmation;
  } catch (error) {
    if (!isClosedTask(error)) {
      throw error;
    }
  } finally {
    telemetry.abort();
  }
}
