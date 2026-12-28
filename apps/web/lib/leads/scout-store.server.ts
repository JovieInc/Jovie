import 'server-only';
import { createHash } from 'node:crypto';
import { and, asc, eq, inArray, or } from 'drizzle-orm';
import type { TransactionType } from '@/lib/db/client/types';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import {
  leadFunnelEvents as events,
  type Lead,
  leads,
} from '@/lib/db/schema/leads';
import { filterEmail } from './email-filter';
import { existingRelationshipHold } from './existing-relationships';
import { detectRepresentation } from './management-filter';
import {
  applyScoutAction,
  emptyReview,
  pickHold,
  type ScoutCommand,
  type ScoutRow,
  scoutReview,
} from './scout';

const REVIEW = 'scout.review';
const fields = {
  id: leads.id,
  creatorProfileId: leads.creatorProfileId,
  linktreeHandle: leads.linktreeHandle,
  displayName: leads.displayName,
  instagramHandle: leads.instagramHandle,
  bio: leads.bio,
  hasRepresentation: leads.hasRepresentation,
  contactEmail: leads.contactEmail,
  emailInvalid: leads.emailInvalid,
  emailSuspicious: leads.emailSuspicious,
};
type Artist = Pick<Lead, keyof typeof fields>;

function identityOf(artist: Artist) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        artist.id,
        artist.creatorProfileId,
        artist.linktreeHandle,
        artist.contactEmail,
      ])
    )
    .digest('hex');
}

export function projectScoutRows(
  artists: Artist[],
  stored: { leadId: string; metadata: Record<string, unknown> | null }[],
  ids: string[],
  today: string
): ScoutRow[] {
  const reviews = new Map(
    stored.map(row => [
      row.leadId,
      {
        review: scoutReview.parse(row.metadata?.review),
        identity: row.metadata?.identity,
      },
    ])
  );
  return artists
    .filter(artist => ids.includes(artist.id))
    .map(artist => {
      const aliases = artists.filter(
        other =>
          other.id === artist.id ||
          (artist.creatorProfileId !== null &&
            artist.creatorProfileId === other.creatorProfileId)
      );
      const saved = reviews.get(artist.id);
      const identity = identityOf(artist);
      const review = saved?.review ?? emptyReview();
      const address = filterEmail(artist.contactEmail ?? '');
      const holds = {
        represented: aliases.some(
          a =>
            a.hasRepresentation ||
            detectRepresentation(a.contactEmail, a.bio).hasRepresentation
        ),
        relationship: aliases.some(a =>
          existingRelationshipHold({ ...a, handle: a.linktreeHandle })
        ),
        badAddress:
          artist.emailInvalid ||
          artist.emailSuspicious ||
          address.invalid ||
          address.suspicious,
      };
      const active = aliases
        .flatMap(a => {
          const pick = reviews.get(a.id)?.review.pick;
          return pick && pickHold(pick, today) ? [pick] : [];
        })
        .sort((a, b) => b.endsOn.localeCompare(a.endsOn));
      return {
        ...review,
        leadId: artist.id,
        identity,
        today,
        contactEmail: artist.contactEmail,
        checks:
          saved?.identity === identity ? review.checks : emptyReview().checks,
        pick: active[0] ?? null,
        holds,
      };
    });
}

async function readRows(tx: TransactionType, ids: string[], lock: boolean) {
  const profiles = tx
    .select({ id: leads.creatorProfileId })
    .from(leads)
    .where(inArray(leads.id, ids));
  const query = tx
    .select(fields)
    .from(leads)
    .where(
      or(inArray(leads.id, ids), inArray(leads.creatorProfileId, profiles))
    )
    .orderBy(asc(leads.id));
  const artists = await (lock ? query.for('update') : query);
  if (!artists.length) return [];
  const stored = await tx
    .select({ leadId: events.leadId, metadata: events.metadata })
    .from(events)
    .where(
      and(
        eq(events.eventType, REVIEW),
        inArray(
          events.leadId,
          artists.map(a => a.id)
        )
      )
    );
  return projectScoutRows(
    artists,
    stored,
    ids,
    new Date().toISOString().slice(0, 10)
  );
}

export function listScoutRows(actorId: string, ids: string[]) {
  return runAtomicDbOperation(tx => readRows(tx, ids, false), {
    actorId,
    system: true,
    retry: 'never',
    isolationLevel: 'repeatable read',
  });
}

export function saveScoutReview(actorId: string, command: ScoutCommand) {
  return runAtomicDbOperation(
    async tx => {
      const [row] = await readRows(tx, [command.leadId], true);
      if (!row || row.identity !== command.identity)
        return {
          error: 'Artist or address changed. Reload before continuing.',
        };
      const {
        leadId,
        identity,
        holds,
        today: _today,
        contactEmail: _address,
        ...review
      } = row;
      const occurredAt = new Date();
      const next = applyScoutAction(review, command, holds, occurredAt);
      if ('error' in next) return next;
      const metadata = { actorId, identity, review: next };
      await tx
        .insert(events)
        .values({ leadId, eventType: REVIEW, metadata, occurredAt })
        .onConflictDoUpdate({
          target: [events.leadId, events.eventType],
          set: { metadata, occurredAt },
        });
      if (command.action.type === 'draft') {
        await tx.insert(events).values({
          leadId,
          eventType: `scout.draft:${next.revision}`,
          metadata,
          occurredAt,
        });
      }
      return { revision: next.revision };
    },
    { actorId, system: true, retry: 'never', isolationLevel: 'read committed' }
  );
}
