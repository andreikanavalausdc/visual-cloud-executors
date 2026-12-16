import { z } from 'zod';

export const attemptEnvelopeV1 = {
  contract_version: z.literal(1),
  attempt_id: z.uuid(),
};
