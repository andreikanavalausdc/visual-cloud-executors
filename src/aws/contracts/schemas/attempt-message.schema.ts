import { z } from 'zod';

export const attemptMessageSchema = z.strictObject({
  attempt_id: z.uuid(),
  task_token: z.string().min(1).max(2048),
});
