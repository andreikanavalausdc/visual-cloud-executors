import type { z } from 'zod';

import type { workerEnvironment } from '../schemas/worker-environment.schema';

export type WorkerEnvironment = z.infer<typeof workerEnvironment>;
