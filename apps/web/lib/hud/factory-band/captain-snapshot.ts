import { z } from 'zod';
import { redactSensitiveString } from '@/lib/sentry/redact-sensitive';
import {
  CAPTAIN_SNAPSHOT_WRITERS,
  CAPTAIN_STATUSES,
  type CaptainReading,
  CLOCK_SKEW_MS,
} from './contract';

/** Marks the one Linear comment the captain watchdog rewrites on every run. */
export const CAPTAIN_SNAPSHOT_SCHEMA = 'ovie.captain-snapshot.v1';

const MAX_CAPTAINS = 40;
const JSON_BLOCK = /```(?:json)?[^\S\n]*\n([\s\S]*?)\n[^\S\n]*```/g;

function plainText(max: number) {
  return z.string().transform(value => {
    const text = redactSensitiveString(value.replace(/\s+/g, ' ').trim());
    return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
  });
}

function optionalText(max: number) {
  return plainText(max)
    .nullish()
    .transform(value => value || null);
}

const isoTime = z.iso
  .datetime({ offset: true })
  .transform(value => new Date(value).toISOString());

const captainSchema = z.object({
  name: plainText(40).pipe(z.string().min(1)),
  thread: z.string().regex(/^[A-Z]{2,8}-\d{1,7}$/),
  status: z.enum(CAPTAIN_STATUSES),
  model: optionalText(80),
  lastTurnAt: isoTime.nullish().transform(value => value ?? null),
  item: optionalText(160),
  blocker: optionalText(160),
});

const snapshotSchema = z.object({
  schema: z.literal(CAPTAIN_SNAPSHOT_SCHEMA),
  writer: z.enum(CAPTAIN_SNAPSHOT_WRITERS),
  readAt: isoTime,
  captains: z
    .array(captainSchema)
    .min(1)
    .max(MAX_CAPTAINS)
    .refine(
      captains =>
        new Set(captains.map(captain => captain.thread)).size ===
        captains.length
    ),
});

type Snapshot = z.infer<typeof snapshotSchema>;

function snapshotsIn(body: string): Snapshot[] {
  return [...body.matchAll(JSON_BLOCK)].flatMap(([, block]) => {
    try {
      const parsed = snapshotSchema.safeParse(JSON.parse(block ?? ''));
      return parsed.success ? [parsed.data] : [];
    } catch {
      return [];
    }
  });
}

/**
 * Newest valid captain snapshot in the comments. Fields outside the schema are
 * dropped, and every text field is data: shortened, scrubbed and never run.
 */
export function readCaptainSnapshot(
  bodies: readonly string[],
  now: number,
  lastReadAt: string | null = null
): CaptainReading {
  const marked = bodies.filter(body => body.includes(CAPTAIN_SNAPSHOT_SCHEMA));
  if (marked.length === 0) return { state: 'missing', lastReadAt };
  const newest = marked
    .flatMap(snapshotsIn)
    .filter(snapshot => Date.parse(snapshot.readAt) - now <= CLOCK_SKEW_MS)
    .sort((a, b) => b.readAt.localeCompare(a.readAt))[0];
  if (!newest) return { state: 'unreadable', lastReadAt };
  return {
    state: 'read',
    readAt: newest.readAt,
    writer: newest.writer,
    captains: newest.captains,
  };
}
