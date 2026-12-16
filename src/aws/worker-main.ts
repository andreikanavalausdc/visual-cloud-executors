import { setTimeout as wait } from 'node:timers/promises';

import { ReceiveMessageCommand, SQSClient } from '@aws-sdk/client-sqs';

import { pollTimeoutMs, pollWaitSeconds, workerRetryDelayMs } from './constants/aws.constants';
import { workerEnvironment } from './contracts/schemas/worker-environment.schema';
import { processWorkerMessage } from './process-worker-message';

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
          new ReceiveMessageCommand({ QueueUrl: queueUrl, MaxNumberOfMessages: 1, WaitTimeSeconds: pollWaitSeconds }),
          { abortSignal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(pollTimeoutMs)]) },
        );

        for (const message of messages) {
          await processWorkerMessage(client, settings, message);
        }
      } catch {
        if (!shutdown.signal.aborted) {
          console.error('Worker attempt delivery failed');
          await wait(workerRetryDelayMs);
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
