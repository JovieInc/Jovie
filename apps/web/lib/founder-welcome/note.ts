import { type Note, needsLine } from '@/lib/email/lifecycle/purposes';
import type { Facts } from '@/lib/email/lifecycle/rules';
import { founderNote } from '@/lib/email/lifecycle/templates';
import type { SummerCard, SummerCardInput } from '@/lib/ovie/summer-cards';
import { founderWelcomeCardKey } from './runner';

type Review = Pick<
  SummerCard,
  'status' | 'recipient' | 'body' | 'comment' | 'resolution' | 'kind'
>;
export interface ReviewPath {
  read: (key: string) => Promise<Review | null>;
  file: (input: SummerCardInput) => Promise<void>;
}

// Only a founder decision can supply edits. An unrelated comment, expired
// card, different artist, or a changed recipient never authorizes delivery.
export async function reviewedNote(
  id: Note,
  f: Facts,
  mode: 'automatic' | 'by-hand',
  cards: ReviewPath
) {
  const draft = founderNote(id, f);
  if (mode === 'automatic' && !needsLine(id)) return draft.text;
  const body = 'Subject: ' + draft.subject + '\n\n' + draft.text;
  const key = founderWelcomeCardKey(
    f.entryId ?? f.userId,
    f.email,
    [id, f.profileId, body].join('\n')
  );
  const card = await cards.read(key);
  if (!card) {
    // Even automatic music notes need a place for the founder to supply the line.
    await cards.file({
      idempotencyKey: key,
      kind: 'outbound',
      product: 'jov',
      title: 'Founder note to ' + f.handle.slice(0, 40),
      body,
      recipient: f.email,
      amountUsd: null,
      preflightReceiptId: null,
      evidence: [],
      recommendation: 'Send',
      facts: [
        needsLine(id)
          ? 'Use Line: followed by one sentence about their music.'
          : 'Use Body: followed by the edited note, or send as written.',
      ],
      defaultIfSilent: 'Do not send.',
      defaultDecision: null,
      decideBy: null,
    });
    return null;
  }
  if (
    card.kind !== 'outbound' ||
    card.recipient !== f.email ||
    card.status !== 'approved' ||
    card.resolution !== 'founder' ||
    card.body !== body
  )
    return null;
  const edit = card.comment?.trim();
  if (needsLine(id)) {
    const line = edit?.match(/^Line:\s*([^\r\n]+)$/u)?.[1].trim();
    if (!line || line.includes('[LINE]')) return null;
    return founderNote(id, f, line).text;
  }
  if (!edit) return draft.text;
  return edit.startsWith('Body:') ? edit.slice(5).trim() || null : null;
}
