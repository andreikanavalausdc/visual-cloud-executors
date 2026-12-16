import { z } from 'zod';

import { attemptJobV1Schema } from './attempt-job-v1.schema';

export const attemptDispatchSchema = z.strictObject({
  owner_id: z.uuid(),
  job: attemptJobV1Schema,
});
