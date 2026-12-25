import { z } from 'zod';

export const attemptErrorV1Schema = z.discriminatedUnion('code', [
  z.strictObject({ code: z.literal('INPUT_IMAGE_INVALID'), message: z.string().min(1) }),
  z.strictObject({
    code: z.literal('INPUT_CSV_INVALID'),
    message: z.string().min(1),
  }),
  z.strictObject({
    code: z.literal('INPUT_COLUMN_MISSING'),
    message: z.string().min(1),
    column: z.string().min(1),
  }),
  z.strictObject({
    code: z.literal('INPUT_NUMBER_INVALID'),
    message: z.string().min(1),
    column: z.string().min(1),
    record_number: z.int().min(2),
  }),
  z.strictObject({
    code: z.literal('INPUT_COLUMN_CONFLICT'),
    message: z.string().min(1),
    column: z.string().min(1),
  }),
  z.strictObject({
    code: z.literal('OUTPUT_INVALID'),
    message: z.string().min(1),
  }),
  z.strictObject({
    code: z.literal('INPUT_UNAVAILABLE'),
    message: z.string().min(1),
  }),
]);
