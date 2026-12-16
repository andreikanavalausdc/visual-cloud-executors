import type { z } from 'zod';

import type { adapterEnvironment } from '../schemas/adapter-environment.schema';

export type AdapterEnvironment = z.infer<typeof adapterEnvironment>;
