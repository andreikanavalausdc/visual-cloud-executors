import { z } from 'zod';

import { serviceTokenSchema } from '../../../contracts/schemas/service-token.schema';

const loopbackOrigin = z.url().refine((value) => {
  const url = new URL(value);
  return value === url.origin && url.protocol === 'http:' && url.hostname === '127.0.0.1';
});

export const adapterEnvironment = z.object({
  LOCAL_EXECUTOR_PORT: z.coerce.number().int().min(1).max(65535).default(3005),
  LOCAL_EXECUTOR_TOKEN: serviceTokenSchema,
  RUNS_ORIGIN: loopbackOrigin.default('http://127.0.0.1:3004'),
  UPLOADS_ORIGIN: loopbackOrigin.default('http://127.0.0.1:3003'),
  UPLOADS_INTERNAL_TOKEN: serviceTokenSchema,
});
