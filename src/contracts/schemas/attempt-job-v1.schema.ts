import { z } from 'zod';

import { csvAttemptJobV1Schema } from './csv-attempt-job-v1.schema';
import { imageAttemptJobV1Schema } from './image-attempt-job-v1.schema';
export const attemptJobV1Schema = z.discriminatedUnion('input_kind', [csvAttemptJobV1Schema, imageAttemptJobV1Schema]);
