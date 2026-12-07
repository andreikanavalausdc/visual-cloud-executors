import { setTimeout as wait } from 'node:timers/promises';

import { DeleteMessageCommand, ReceiveMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import { z } from 'zod';

import { awsAttemptEnvironment, executeAwsAttempt } from './aws-attempt';

const workerEnvironment = awsAttemptEnvironment.extend({ AWS_ATTEMPT_QUEUE_URL: z.url({ protocol: /^https$/ }) });

async function main(): Promise<void> {
  const settings = workerEnvironment.parse(process.env);
  const queueUrl = settings.AWS_ATTEMPT_QUEUE_URL;
  const client = new SQSClient({});
  const shutdown = new AbortController();
  const stop = (): void => shutdown.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  try {
    while (!shutdown.signal.aborted) {
      try {
        const { Messages: messages = [] } = await client.send(
          new ReceiveMessageCommand({ QueueUrl: queueUrl, MaxNumberOfMessages: 1, WaitTimeSeconds: 20 }),
          { abortSignal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(25_000)]) },
        );
        for (const message of messages) {
          if (!message.Body || !message.ReceiptHandle) {
            continue;
          }
          const payload: unknown = JSON.parse(message.Body);
          await executeAwsAttempt(settings, 'WORKER', payload);
          await client.send(new DeleteMessageCommand({ QueueUrl: queueUrl, ReceiptHandle: message.ReceiptHandle }), {
            abortSignal: AbortSignal.timeout(4500),
          });
        }
      } catch {
        if (!shutdown.signal.aborted) {
          console.error('Worker attempt delivery failed');
          await wait(1000);
        }
      }
    }
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    client.destroy();
  }
}

main().catch(() => {
  console.error('Worker startup failed');
  process.exitCode = 1;
});
