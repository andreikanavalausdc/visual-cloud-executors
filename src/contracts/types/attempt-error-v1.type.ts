import type { z } from 'zod';

import type { attemptErrorV1Schema } from '../schemas/attempt-error-v1.schema';

export type AttemptErrorV1 = z.infer<typeof attemptErrorV1Schema>;
