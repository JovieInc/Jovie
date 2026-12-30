import 'server-only';

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, desc, sql as drizzleSql, eq, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import { playlistDrafts as drafts } from '@/lib/db/schema/playlist-drafts';
import { decryptPII, encryptPII } from '@/lib/utils/pii-encryption';

const active = and(
  isNull(drafts.disabledAt),
  gt(drafts.expiresAt, drizzleSql`now()`)
);
const fields = {
  title: drafts.title,
  curator: drafts.curator,
  playlistId: drafts.playlistId,
};
const summary = { id: drafts.id, ...fields, expiresAt: drafts.expiresAt };
const digest = (token: string) =>
  createHash('sha256').update(token).digest('hex');
const context = (id: string) =>
  ['playlist_drafts', id, 'access_token'] as const;
const staff = (actorId: string) =>
  ({ actorId, retry: 'serialization' }) as const;
const name = z
  .string()
  .trim()
  .min(1)
  .regex(/^[^@\p{Cc}]+$/u);
const input = z
  .object({
    title: name.max(240),
    curator: name.max(120),
    link: z
      .string()
      .trim()
      .max(2048)
      .regex(
        /^https:\/\/open\.spotify\.com\/(?:intl-(?<locale>[a-z]{2})\/)?playlist\/[a-zA-Z0-9]{22}\/?(?:[?#].*)?$/
      ),
  })
  .strict();

export async function createDraft(actorId: string, data: unknown) {
  const parsed = input.safeParse(data);
  if (!parsed.success) return null;
  const { title, curator, link } = parsed.data;
  const playlistId = new URL(link).pathname.split('/').filter(Boolean).at(-1);
  const id = randomUUID();
  const token = randomBytes(32).toString('base64url');
  const encryptedToken = encryptPII(token, context(id));
  if (!playlistId || !encryptedToken || encryptedToken === token)
    throw new Error('Draft storage unavailable');
  const [row] = await runAtomicDbOperation(
    tx =>
      tx
        .insert(drafts)
        .values({
          id,
          playlistId,
          title,
          curator,
          encryptedToken,
          tokenDigest: digest(token),
          expiresAt: drizzleSql`now() + interval '1440 hours'`,
        })
        .returning(summary),
    staff(actorId)
  );
  return row;
}

export function listDrafts(actorId: string) {
  return runAtomicDbOperation(
    tx =>
      tx
        .select(summary)
        .from(drafts)
        .where(active)
        .orderBy(desc(drafts.createdAt))
        .limit(100),
    staff(actorId)
  );
}

export async function draftPath(actorId: string, id: string) {
  const [row] = await runAtomicDbOperation(
    tx =>
      tx
        .select({
          encrypted: drafts.encryptedToken,
          digest: drafts.tokenDigest,
        })
        .from(drafts)
        .where(and(active, eq(drafts.id, z.uuid().parse(id))))
        .limit(1),
    staff(actorId)
  );
  if (!row) return null;
  const token = decryptPII(row.encrypted, context(id));
  if (!token || digest(token) !== row.digest) return null;
  return `/playlists/draft/${token}`;
}

export async function disableDraft(actorId: string, id: string) {
  await runAtomicDbOperation(
    tx =>
      tx
        .update(drafts)
        .set({ disabledAt: drizzleSql`now()` })
        .where(
          and(isNull(drafts.disabledAt), eq(drafts.id, z.uuid().parse(id)))
        ),
    staff(actorId)
  );
}

export async function resolveDraft(token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [row] = await runAtomicDbOperation(
    tx =>
      tx
        .select(fields)
        .from(drafts)
        .where(and(active, eq(drafts.tokenDigest, digest(token))))
        .limit(1),
    { actorId: 'playlist-draft-reader', retry: 'serialization' }
  );
  return row ?? null;
}
