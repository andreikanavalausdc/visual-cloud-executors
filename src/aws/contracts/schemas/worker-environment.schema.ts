import { z } from 'zod';

import { awsAttemptEnvironment } from './aws-attempt-environment.schema';

export const workerEnvironment = awsAttemptEnvironment.extend({
  AWS_ATTEMPT_QUEUE_URL: z.url({ protocol: /^https$/ }),
});
