import type { AttemptDispatch } from '../../../contracts/types/attempt-dispatch.type';

export type AttemptClaimResult =
  { claimed: false; cancelled: boolean } | { claimed: true; dispatch: AttemptDispatch | null };
