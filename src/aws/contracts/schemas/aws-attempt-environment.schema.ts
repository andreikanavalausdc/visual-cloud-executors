import { z } from 'zod';

import { serviceTokenSchema } from '../../../contracts/schemas/service-token.schema';

const httpsOrigin = z.url({ protocol: /^https$/ }).refine((value) => new URL(value).origin === value);

export const awsAttemptEnvironment = z.object({
  RUNS_ORIGIN: httpsOrigin,
  AWS_EXECUTOR_TOKEN: serviceTokenSchema,
  UPLOADS_ORIGIN: httpsOrigin,
  UPLOADS_INTERNAL_TOKEN: serviceTokenSchema,
});
