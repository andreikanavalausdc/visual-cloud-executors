import { awsAttemptEnvironment, executeAwsAttempt } from './aws-attempt';

const settings = awsAttemptEnvironment.parse(process.env);

export async function handler(event: unknown): Promise<void> {
  try {
    await executeAwsAttempt(settings, 'LAMBDA', event);
  } catch {
    throw new Error('Lambda attempt delivery failed');
  }
}
