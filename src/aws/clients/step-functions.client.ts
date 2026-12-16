import {
  InvalidToken,
  SendTaskFailureCommand,
  SendTaskHeartbeatCommand,
  SendTaskSuccessCommand,
  SFNClient,
  TaskDoesNotExist,
  TaskTimedOut,
} from '@aws-sdk/client-sfn';

import type { AttemptResultV1 } from '../../contracts/types/attempt-result-v1.type';
import { taskTimeoutMs } from '../constants/aws.constants';

export class StepFunctionsClient {
  private static readonly client = new SFNClient({});

  constructor(private readonly taskToken: string) {}

  async heartbeat(): Promise<boolean> {
    try {
      await StepFunctionsClient.client.send(new SendTaskHeartbeatCommand({ taskToken: this.taskToken }), {
        abortSignal: AbortSignal.timeout(taskTimeoutMs),
      });

      return true;
    } catch (error) {
      if (this.isClosedTask(error)) {
        return false;
      }

      throw error;
    }
  }

  async complete(result: AttemptResultV1 | null): Promise<void> {
    const options = { abortSignal: AbortSignal.timeout(taskTimeoutMs) };

    try {
      // A reported CSV failure is still a valid task result.
      if (result) {
        await StepFunctionsClient.client.send(
          new SendTaskSuccessCommand({ taskToken: this.taskToken, output: JSON.stringify(result) }),
          options,
        );
      } else {
        await StepFunctionsClient.client.send(
          new SendTaskFailureCommand({ taskToken: this.taskToken, error: 'ExecutorFailed' }),
          options,
        );
      }
    } catch (error) {
      if (!this.isClosedTask(error)) {
        throw error;
      }
    }
  }

  private isClosedTask(error: unknown): boolean {
    return error instanceof TaskTimedOut || error instanceof TaskDoesNotExist || error instanceof InvalidToken;
  }
}
