import { APPROVAL_CONTRACT } from '../contract';
import {
  APPROVAL_LEASE_MS,
  type ApprovalQueueEvent,
  type ApprovalQueueStore,
  closedEvent,
  openedEvent,
  type QueuedApproval,
  type RefillLease,
} from '../queue';

interface StoredEvent extends ApprovalQueueEvent {
  refilledAt: string | null;
}

/**
 * In-memory `ApprovalQueueStore` with the same guarded-write semantics as the
 * Postgres store: one open item per dedupe key, conditional close and claim,
 * idempotent event ids. Tests only.
 */
export function createMemoryApprovalQueueStore() {
  const leases = new Map<string, { owner: string; until: number }>();
  function checkLease(lease?: RefillLease) {
    if (lease && leases.get(lease.key)?.owner !== lease.owner)
      throw new Error('Refill lease lost');
  }
  function pending(key: string) {
    return [...events.values()].filter(
      event =>
        event.queueKey === key &&
        event.type === 'ovie.queue.action' &&
        !event.refilledAt
    );
  }
  const items = new Map<string, QueuedApproval>();
  const events = new Map<string, StoredEvent>();

  function append(list: readonly ApprovalQueueEvent[]): string[] {
    const inserted: string[] = [];
    for (const event of list) {
      if (events.has(event.id)) continue;
      events.set(event.id, { ...event, refilledAt: null });
      inserted.push(event.id);
    }
    return inserted;
  }

  function sameQueue(
    item: QueuedApproval,
    identity: { workspace: string; recipientUserId: string }
  ) {
    return (
      item.workspace === identity.workspace &&
      item.recipientUserId === identity.recipientUserId
    );
  }

  const store: ApprovalQueueStore = {
    async get(id) {
      return items.get(id) ?? null;
    },
    async existingDedupeKeys(keys) {
      const all = new Set([...items.values()].map(item => item.dedupeKey));
      return new Set(keys.filter(key => all.has(key)));
    },
    async findBySourceRef(identity, source, sourceRef) {
      const matches = [...items.values()]
        .filter(
          item =>
            sameQueue(item, identity) &&
            item.source === source &&
            item.sourceRef === sourceRef
        )
        .sort(
          (a, b) =>
            Number(b.state === 'open') - Number(a.state === 'open') ||
            b.createdAt.localeCompare(a.createdAt)
        );
      return matches[0] ?? null;
    },
    async listOpen(identity) {
      return [...items.values()]
        .filter(item => sameQueue(item, identity) && item.state === 'open')
        .sort(
          (a, b) =>
            a.rank - b.rank ||
            a.createdAt.localeCompare(b.createdAt) ||
            a.id.localeCompare(b.id)
        );
    },
    async open(item, now, lease) {
      checkLease(lease);
      const superseded: QueuedApproval[] = [];
      for (const current of items.values()) {
        if (
          sameQueue(current, item) &&
          current.state === 'open' &&
          current.source === item.source &&
          current.sourceRef === item.sourceRef &&
          current.dedupeKey !== item.dedupeKey
        ) {
          const closed: QueuedApproval = {
            ...current,
            state: 'superseded',
            decidedAt: now,
            claimedBy: null,
            leaseExpiresAt: null,
          };
          items.set(current.id, closed);
          superseded.push(closed);
        }
      }
      const taken = [...items.values()].some(
        current =>
          current.dedupeKey === item.dedupeKey && current.state === 'open'
      );
      if (!taken) items.set(item.id, item);
      append([
        ...superseded.map(item => closedEvent(item)),
        ...(taken ? [] : [openedEvent(item)]),
      ]);
      return { inserted: !taken, superseded };
    },
    async close(id, close, extra, guard, lease) {
      checkLease(lease);
      const current = items.get(id);
      if (!current || current.state !== 'open') return null;
      if (
        guard &&
        current.claimedBy !== null &&
        current.claimedBy !== guard.holder &&
        current.leaseExpiresAt !== null &&
        Date.parse(current.leaseExpiresAt) > Date.parse(guard.now)
      ) {
        return null;
      }
      const { audit, ...fields } = close;
      const closed: QueuedApproval = {
        ...current,
        ...fields,
        claimedBy: null,
        leaseExpiresAt: null,
      };
      items.set(id, closed);
      append([closedEvent(closed, audit ?? null), ...extra]);
      return closed;
    },
    async claim(id, holder, now, until) {
      const current = items.get(id);
      if (!current || current.state !== 'open') return null;
      const free =
        current.leaseExpiresAt === null ||
        Date.parse(current.leaseExpiresAt) <= Date.parse(now) ||
        current.claimedBy === holder;
      if (!free) return null;
      const claimed = { ...current, claimedBy: holder, leaseExpiresAt: until };
      items.set(id, claimed);
      return claimed;
    },
    async release(id, holder) {
      const current = items.get(id);
      if (!current || current.claimedBy !== holder) return false;
      items.set(id, { ...current, claimedBy: null, leaseExpiresAt: null });
      return true;
    },
    async releaseLapsedLeases(identity, now) {
      let released = 0;
      for (const current of items.values()) {
        if (
          sameQueue(current, identity) &&
          current.state === 'open' &&
          current.leaseExpiresAt !== null &&
          Date.parse(current.leaseExpiresAt) <= Date.parse(now)
        ) {
          items.set(current.id, {
            ...current,
            claimedBy: null,
            leaseExpiresAt: null,
          });
          released += 1;
        }
      }
      return released;
    },
    async appendEvents(list) {
      return append(list);
    },
    async claimRefill({ key, owner }, now) {
      const current = leases.get(key);
      if (current && current.until > Date.parse(now)) return null;
      leases.set(key, {
        owner,
        until: Date.parse(now) + APPROVAL_LEASE_MS.default,
      });
      return pending(key).map(event => event.id);
    },
    async finishRefill({ key, owner }, completed, now) {
      const current = leases.get(key);
      if (current?.owner !== owner || current.until <= Date.parse(now))
        return false;
      leases.delete(key);
      if (!completed) return false;
      for (const id of completed) {
        const event = events.get(id);
        if (event) event.refilledAt = now;
      }
      return pending(key).length > 0;
    },
  };

  return {
    store,
    items,
    events,
    eventsOfType(type: ApprovalQueueEvent['type']) {
      return [...events.values()].filter(event => event.type === type);
    },
  };
}

/** The standards fields of a plain Approve / Reject item, for fixtures. */
export function plainApprovalFields(itemType: string) {
  return {
    itemType,
    actor: null,
    origin: null,
    requestedSchema: null,
    evidence: [],
    spend: null,
    expiresAt: null,
    traceparent: null,
  } as const;
}

/** A customer profile approval as the mobile routes read it, for fixtures. */
export const profileApprovalFixture: QueuedApproval = {
  contract: APPROVAL_CONTRACT,
  id: 'approval-1',
  recipientUserId: 'creator-1',
  workspace: 'customer',
  source: 'profile-approval',
  sourceRef: 'profile-approval-1',
  revision: 'revision-1',
  dedupeKey: 'dedupe-1',
  title: 'Review the profile artwork?',
  recommendation: 'Keep the current crop.',
  facts: ['The crop matches the approved version.'],
  risk: 'low',
  screenshotUrl: null,
  deepLink: '/app/inbox',
  decisionDefault: null,
  ...plainApprovalFields('customer.profile-approval'),
  state: 'open',
  createdAt: '2026-12-06T00:00:00.000Z',
  decidedAt: null,
  decision: null,
  decidedVia: null,
  rank: 2,
  payload: { internal: 'not for the client' },
  claimedBy: 'internal-lease-owner',
  leaseExpiresAt: null,
};
