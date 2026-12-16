import type { z } from 'zod';

import type { attemptJobV1Schema } from '../schemas/attempt-job-v1.schema';

export type AttemptJobV1 = z.infer<typeof attemptJobV1Schema>;
