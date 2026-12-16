import { z } from 'zod';

export const uploadReferenceV1Schema = z.strictObject({
  upload_id: z.uuid(),
});
