import { awsAttemptEnvironment, executeAwsAttempt } from './aws-attempt';

const settings = awsAttemptEnvironment.parse(process.env);

export async function handler(event: unknown, context: { awsRequestId: string }): Promise<void> {
  try {
    await executeAwsAttempt(settings, 'LAMBDA', event, context.awsRequestId);
  } catch {
    throw new Error('Lambda attempt delivery failed');
  }
}
