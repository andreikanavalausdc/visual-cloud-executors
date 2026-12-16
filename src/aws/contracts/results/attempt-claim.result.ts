import type { AttemptDispatch } from '../../../contracts/types/attempt-dispatch.type';

export type AttemptClaimResult = { claimed: false } | { claimed: true; dispatch: AttemptDispatch | null };
