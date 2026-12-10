import { constants } from 'node:fs';
import { open, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { displayValue, JovieInputError } from './client.js';

export type OutboxEntry = {
  correlationId: string;
  to: string;
  body: string;
  refs: string[];
  createdAt: string;
};
const MAX_OUTBOX_ENTRY_BYTES = 32 * 1024;
export const CORRELATION_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{7,127}$/;
export const OUTBOX_RECIPIENT = /^(?:all|[a-z][a-z0-9-]{1,31})$/;

function isOutboxEntry(value: unknown): value is OutboxEntry {
  if (!value || typeof value !== 'object') return false;
  const { correlationId, to, body, refs, createdAt } = value as Record<
    string,
    unknown
  >;
  return (
    typeof correlationId === 'string' &&
    CORRELATION_ID.test(correlationId) &&
    typeof to === 'string' &&
    OUTBOX_RECIPIENT.test(to) &&
    typeof body === 'string' &&
    body.trim().length > 0 &&
    body.length <= 4_000 &&
    Array.isArray(refs) &&
    refs.length <= 8 &&
    refs.every(ref => typeof ref === 'string' && ref.length <= 200) &&
    typeof createdAt === 'string' &&
    Number.isFinite(Date.parse(createdAt))
  );
}

export async function listOutbox(dir: string) {
  let names: string[] = [];
  try {
    names = (await readdir(dir)).filter(name => name.endsWith('.json')).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw new JovieInputError(
      'Cannot read the mesh outbox. Check its directory and permissions.'
    );
  }
  const entries: { file: string; entry: OutboxEntry }[] = [];
  for (const name of names) {
    const file = join(dir, name);
    let text: string;
    try {
      const handle = await open(
        file,
        constants.O_RDONLY | constants.O_NONBLOCK
      );
      try {
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size > MAX_OUTBOX_ENTRY_BYTES)
          throw new Error('Expected a bounded outbox file.');
        text = new TextDecoder('utf-8', { fatal: true }).decode(
          await handle.readFile()
        );
      } finally {
        await handle.close();
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw new JovieInputError(
        `Cannot read mesh outbox entry ${displayValue(name)}. Check its encoding and permissions.`
      );
    }
    let entry: unknown;
    try {
      entry = JSON.parse(text);
    } catch {
      // The shape check handles malformed JSON too.
    }
    if (!isOutboxEntry(entry))
      throw new JovieInputError(
        `Invalid mesh outbox entry ${displayValue(name)}. Repair or move it before retrying.`
      );
    entries.push({ file, entry });
  }
  return entries;
}
