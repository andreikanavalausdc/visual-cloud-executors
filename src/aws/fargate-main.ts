import { awsAttemptEnvironment, executeAwsAttempt } from './aws-attempt';

async function main(): Promise<void> {
  const settings = awsAttemptEnvironment.parse(process.env);
  const [attemptId, taskToken] = process.argv.slice(2);

  await executeAwsAttempt(settings, 'FARGATE', { attempt_id: attemptId, task_token: taskToken });
}

main().catch(() => {
  console.error('Fargate attempt delivery failed');
  process.exitCode = 1;
});
