import type { z } from 'zod';

import type { attemptResultV1Schema } from '../schemas/attempt-result-v1.schema';

export type AttemptResultV1 = z.infer<typeof attemptResultV1Schema>;
