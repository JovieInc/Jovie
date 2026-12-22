import type { ApprovalSource } from './contract';
import type {
  ApprovalClose,
  ApprovalQueueIdentity,
  ApprovalQueueStore,
  QueuedApproval,
} from './queue-types';

export interface ApprovalSourceCloseInput {
  readonly identity: ApprovalQueueIdentity;
  readonly source: ApprovalSource;
  readonly sourceRef: string;
  readonly close: Omit<ApprovalClose, 'decidedAt'>;
}

/**
 * The source settled an ask on its own (a fleet decision, a default, a
 * record that is gone): close the open item for that source ref with the
 * caller's close and audit line, so nothing waits on a question that no
 * longer exists (charter guard: lost items 0). Null when nothing was open.
 */
export async function closeOpenItemForSource(
  store: ApprovalQueueStore,
  now: Date,
  input: ApprovalSourceCloseInput
): Promise<QueuedApproval | null> {
  const item = await store.findBySourceRef(
    input.identity,
    input.source,
    input.sourceRef
  );
  if (!item || item.state !== 'open') return null;
  return store.close(
    item.id,
    { ...input.close, decidedAt: now.toISOString() },
    []
  );
}
