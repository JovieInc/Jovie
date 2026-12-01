import { z } from 'zod';
import {
  existingRelationshipHold,
  normalizeRelationshipKey,
  type RelationshipArtist,
} from './existing-relationships';
import {
  collectRepresentation,
  representationEmailDomain,
} from './management-filter';

const mailbox = z.enum(['t@timwhite.co', 'tim@jov.ie']);
const publicName = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[\p{L}\p{N}\p{M} .,&'’_+!()-]+$/u)
  .refine(name => !/\d(?:[ .()-]*\d){6}/.test(name));
const handle = z
  .string()
  .trim()
  .regex(/^@?[\p{L}\p{N}._-]{1,100}$/u);
const participant = z.object({
  address: z.email(),
  name: z.string().optional(),
});

export const relationshipBatchInput = z.object({
  date: z.iso.date(),
  checkedMailboxes: z
    .array(mailbox)
    .length(mailbox.options.length)
    .refine(accounts => new Set(accounts).size === mailbox.options.length),
  leads: z.array(
    z.object({
      displayName: publicName,
      handle: handle.nullish(),
      instagramHandle: handle.nullish(),
      bio: z.string().nullish(),
      contactEmail: z.email().nullish(),
      labels: z.array(z.string()).optional(),
    })
  ),
  threads: z.array(
    z.object({
      mailbox,
      id: z.string().regex(/^[a-zA-Z0-9_-]{8,128}$/),
      messages: z.array(
        z.object({
          date: z.iso.date(),
          from: participant,
          to: z.array(participant),
        })
      ),
    })
  ),
});

type Batch = z.infer<typeof relationshipBatchInput>;
type Participant = z.infer<typeof participant>;

const SHARED_MAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'yahoo.com',
  'icloud.com',
  'me.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'gmx.com',
  'mail.com',
  'ymail.com',
  'msn.com',
  'fastmail.com',
]);

function counterpartyMatcher(lead: Batch['leads'][number]) {
  const { credits, contactDomain } = collectRepresentation(lead);
  const keys = new Set(
    [
      lead.displayName,
      lead.handle,
      lead.instagramHandle,
      ...credits.map(credit => credit.name),
    ]
      .map(normalizeRelationshipKey)
      .filter(Boolean)
  );
  const usableDomain = contactDomain && !SHARED_MAIL_DOMAINS.has(contactDomain);
  return (person: Participant) =>
    person.address.toLowerCase() === lead.contactEmail?.toLowerCase() ||
    keys.has(normalizeRelationshipKey(person.name)) ||
    keys.has(normalizeRelationshipKey(person.address.split('@', 1)[0])) ||
    (usableDomain &&
      representationEmailDomain(person.address) === contactDomain);
}

function threadEvidence(
  thread: Batch['threads'][number],
  matches: ReturnType<typeof counterpartyMatcher>,
  batchDate: string
): RelationshipArtist['evidence'] {
  // Require a direct exchange with the same counterparty in one thread.
  const outgoing = new Set<string>();
  const incoming = new Map<string, string>();
  for (const message of thread.messages) {
    if (message.date > batchDate) continue;
    const from = message.from.address.toLowerCase();
    if (from === thread.mailbox) {
      for (const recipient of message.to.filter(matches)) {
        outgoing.add(recipient.address.toLowerCase());
      }
    } else if (
      !mailbox.safeParse(from).success &&
      matches(message.from) &&
      message.to.some(person => person.address.toLowerCase() === thread.mailbox)
    ) {
      const previous = incoming.get(from);
      if (!previous || message.date > previous)
        incoming.set(from, message.date);
    }
  }

  const date = [...incoming]
    .filter(([address]) => outgoing.has(address))
    .map(([, repliedAt]) => repliedAt)
    .sort()
    .at(-1);
  if (date)
    return {
      threadUrl: `https://mail.google.com/mail/#all/${thread.id}`,
      date,
    };
}

export function updateRelationshipBatch(
  batch: Batch,
  previous: readonly RelationshipArtist[]
): RelationshipArtist[] {
  const artists = [...previous];
  const known = new Set(
    previous.flatMap(artist =>
      [artist.name, ...artist.handles].map(normalizeRelationshipKey)
    )
  );
  for (const lead of batch.leads) {
    const handles = [
      ...new Set(
        [lead.handle, lead.instagramHandle].flatMap(value =>
          value ? [value.replace(/^@/, '').toLowerCase()] : []
        )
      ),
    ].sort();
    const keys = [lead.displayName, ...handles]
      .map(normalizeRelationshipKey)
      .filter(Boolean);
    if (
      !keys.length ||
      keys.some(key => known.has(key)) ||
      existingRelationshipHold({ ...lead, handle: lead.handle, labels: [] })
    )
      continue;

    const matches = counterpartyMatcher(lead);
    const evidence = batch.threads
      .flatMap(thread => threadEvidence(thread, matches, batch.date) ?? [])
      .sort(
        (a, b) =>
          b.date.localeCompare(a.date) || a.threadUrl.localeCompare(b.threadUrl)
      )[0];
    if (!evidence) continue;

    artists.push({
      name: lead.displayName,
      handles,
      reason:
        'Existing relationship: Tim exchanged email with the artist or their representation',
      addedAt: batch.date,
      evidence,
    });
    for (const key of keys) known.add(key);
  }
  return artists.sort((a, b) => a.name.localeCompare(b.name, 'en'));
}
