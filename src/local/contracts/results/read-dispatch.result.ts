import type { AttemptDispatch } from '../../../contracts/types/attempt-dispatch.type';

export type ReadDispatchResult = { status: 200; payload: AttemptDispatch } | { status: 400 | 413 };
