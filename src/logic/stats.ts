import { MUTATIONS } from '../config/mutations';
import type { MutationId, RunStats } from './types';

export function applyMutations(base: RunStats, ids: MutationId[]): RunStats {
  return ids.reduce((stats, id) => MUTATIONS[id].apply(stats), { ...base });
}
