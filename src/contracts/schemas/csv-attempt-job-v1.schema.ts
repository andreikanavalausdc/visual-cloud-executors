import { z } from 'zod';

import { attemptEnvelopeV1 } from './attempt-envelope-v1.schema';
import { uploadReferenceV1Schema } from './upload-reference-v1.schema';

const csvJobV1 = {
  ...attemptEnvelopeV1,
  input_kind: z.literal('CSV'),
  operation_version: z.literal(1),
  input: uploadReferenceV1Schema,
  input_delimiter: z.enum([',', ';']).optional(),
};

const columnName = z.string().min(1);

export const csvAttemptJobV1Schema = z.discriminatedUnion('operation_code', [
  z.strictObject({
    ...csvJobV1,
    operation_code: z.literal('validate'),
    parameters: z.strictObject({
      required_columns: z.array(columnName).min(1),
    }),
  }),
  z.strictObject({
    ...csvJobV1,
    operation_code: z.literal('filter'),
    parameters: z.strictObject({
      column: columnName,
      operator: z.enum(['GT', 'LT', 'EQ']),
      value: z.number(),
    }),
  }),
  z.strictObject({
    ...csvJobV1,
    operation_code: z.literal('transform'),
    parameters: z
      .strictObject({ source: columnName, target: columnName })
      .refine(({ source, target }) => source !== target),
  }),
  z.strictObject({
    ...csvJobV1,
    operation_code: z.literal('export'),
    parameters: z.strictObject({ delimiter: z.enum([',', ';']) }),
  }),
]);
