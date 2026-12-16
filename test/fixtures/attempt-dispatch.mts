import { randomUUID } from 'node:crypto';

import type { AttemptDispatch } from '../../src/contracts/types/attempt-dispatch.type.js';

export const dispatch: AttemptDispatch = {
  owner_id: randomUUID(),
  job: {
    contract_version: 1,
    attempt_id: randomUUID(),
    input_kind: 'CSV',
    operation_code: 'export',
    operation_version: 1,
    input: { upload_id: randomUUID() },
    parameters: { delimiter: ';' },
  },
};
