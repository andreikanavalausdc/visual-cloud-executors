import type { Message, SQSClient } from '@aws-sdk/client-sqs';
import { DeleteMessageCommand } from '@aws-sdk/client-sqs';

import { executeAwsAttempt } from './aws-attempt';
import { taskTimeoutMs } from './constants/aws.constants';
import type { WorkerEnvironment } from './contracts/types/worker-environment.type';

export async function processWorkerMessage(
  client: SQSClient,
  settings: WorkerEnvironment,
  message: Message,
): Promise<void> {
  if (!message.Body || !message.ReceiptHandle) {
    return;
  }

  const payload: unknown = JSON.parse(message.Body);

  await executeAwsAttempt(settings, 'WORKER', payload);

  await client.send(
    new DeleteMessageCommand({ QueueUrl: settings.AWS_ATTEMPT_QUEUE_URL, ReceiptHandle: message.ReceiptHandle }),
    { abortSignal: AbortSignal.timeout(taskTimeoutMs) },
  );
}
