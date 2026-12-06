import { z } from 'zod';

export const uploadReferenceV1Schema = z.strictObject({
  upload_id: z.uuid(),
});

const envelopeV1 = {
  contract_version: z.literal(1),
  attempt_id: z.uuid(),
};

const csvJobV1 = {
  ...envelopeV1,
  input_kind: z.literal('CSV'),
  operation_version: z.literal(1),
  input: uploadReferenceV1Schema,
};

const columnName = z.string().min(1);

export const attemptJobV1Schema = z.discriminatedUnion('operation_code', [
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
]);

const csvInputErrorSchema = z.discriminatedUnion('code', [
  z.strictObject({
    code: z.literal('INPUT_CSV_INVALID'),
    message: z.string().min(1),
  }),
  z.strictObject({
    code: z.literal('INPUT_COLUMN_MISSING'),
    message: z.string().min(1),
    column: columnName,
  }),
  z.strictObject({
    code: z.literal('INPUT_NUMBER_INVALID'),
    message: z.string().min(1),
    column: columnName,
    record_number: z.int().min(2),
  }),
]);

export const attemptResultV1Schema = z.discriminatedUnion('outcome', [
  z.strictObject({
    ...envelopeV1,
    outcome: z.literal('SUCCEEDED'),
    output: uploadReferenceV1Schema,
  }),
  z.strictObject({
    ...envelopeV1,
    outcome: z.literal('FAILED'),
    error: csvInputErrorSchema,
  }),
]);

export type UploadReferenceV1 = z.infer<typeof uploadReferenceV1Schema>;
export type AttemptJobV1 = z.infer<typeof attemptJobV1Schema>;
export type AttemptResultV1 = z.infer<typeof attemptResultV1Schema>;
export type CsvInputError = z.infer<typeof csvInputErrorSchema>;
