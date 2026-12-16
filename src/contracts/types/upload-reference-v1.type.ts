import type { z } from 'zod';

import type { uploadReferenceV1Schema } from '../schemas/upload-reference-v1.schema';

export type UploadReferenceV1 = z.infer<typeof uploadReferenceV1Schema>;
