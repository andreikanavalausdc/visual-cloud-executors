import type { z } from 'zod';

import type { awsAttemptEnvironment } from '../schemas/aws-attempt-environment.schema';

export type AwsAttemptEnvironment = z.infer<typeof awsAttemptEnvironment>;
