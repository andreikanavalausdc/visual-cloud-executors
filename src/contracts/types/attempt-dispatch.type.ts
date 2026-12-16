import type { z } from 'zod';

import type { attemptDispatchSchema } from '../schemas/attempt-dispatch.schema';

export type AttemptDispatch = z.infer<typeof attemptDispatchSchema>;
