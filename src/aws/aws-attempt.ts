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

  const response = await fetch(settings.RUNS_ORIGIN + '/internal/v1/attempts/' + attemptId + '/claim', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + settings.AWS_EXECUTOR_TOKEN,
      'Content-Type': 'application/json',
    },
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

  // A claim is consumed once. If output registration committed before an error, Runs can recover it from Uploads.
  const result = await (async () => {
    try {
      const { owner_id: ownerId, job } = attemptDispatch.parse(await response.json());
      if (job.attempt_id !== attemptId) {
        throw new Error('Unexpected claimed attempt');
      }
      return await executeWithUploads(settings, ownerId, job);
    } catch {
      return null;
    }
  })();

  try {
    const options = { abortSignal: AbortSignal.timeout(4500) };
    if (result) {
      await stepFunctions.send(new SendTaskSuccessCommand({ taskToken, output: JSON.stringify(result) }), options);
    } else {
      await stepFunctions.send(new SendTaskFailureCommand({ taskToken, error: 'ExecutorFailed' }), options);
    }
  } catch (error) {
    if (!isClosedTask(error)) {
      throw error;
    }
  }
}
