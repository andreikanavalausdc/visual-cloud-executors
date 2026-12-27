import { z } from 'zod';

import { attemptEnvelopeV1 } from './attempt-envelope-v1.schema';
import { attemptErrorV1Schema } from './attempt-error-v1.schema';
import { uploadReferenceV1Schema } from './upload-reference-v1.schema';

export const attemptResultV1Schema = z.discriminatedUnion('outcome', [
  z.strictObject({
    ...attemptEnvelopeV1,
    outcome: z.literal('CANCELLED'),
  }),
  z.strictObject({
    ...attemptEnvelopeV1,
    outcome: z.literal('SUCCEEDED'),
    output: uploadReferenceV1Schema,
  }),
  z.strictObject({
    ...attemptEnvelopeV1,
    outcome: z.literal('FAILED'),
    error: attemptErrorV1Schema,
  }),
]);
