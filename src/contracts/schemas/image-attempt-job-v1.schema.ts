import { z } from 'zod';

import { attemptEnvelopeV1 } from './attempt-envelope-v1.schema';
import { uploadReferenceV1Schema } from './upload-reference-v1.schema';

const imageJob = {
  ...attemptEnvelopeV1,
  input_kind: z.literal('IMAGE'),
  operation_version: z.literal(1),
  input: uploadReferenceV1Schema,
};
const dimension = z.int().min(1).max(20_000_000);
export const imageAttemptJobV1Schema = z.discriminatedUnion('operation_code', [
  z.strictObject({
    ...imageJob,
    operation_code: z.literal('resize'),
    parameters: z.strictObject({
      max_width: dimension,
      max_height: dimension,
    }),
  }),
  z.strictObject({
    ...imageJob,
    operation_code: z.literal('export'),
    parameters: z.discriminatedUnion('format', [
      z.strictObject({ format: z.literal('PNG') }),
      z.strictObject({ format: z.literal('JPEG'), quality: z.int().min(1).max(100) }),
    ]),
  }),
]);
