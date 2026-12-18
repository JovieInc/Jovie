/**
 * Merch feedback → eval cases (the merch RSI step).
 *
 * Every merch ask shows the artist three designs. What they do next is the
 * signal: the option they pick beats the two they passed over, and anything
 * they say about the designs afterwards ("darker", "no script font", "love
 * the second one") is feedback on that generation. This module turns those
 * rows into eval cases and a pick-rate summary, so quality ratchets from real
 * use instead of from spend on rounds nobody asked for.
 *
 * Pure and deterministic: callers load the rows (see
 * scripts/merch-feedback-mine.ts) and decide where the cases go. Cases carry
 * artist words, so they stay out of git and land in the eval bank only
 * through review.
 */

export interface MerchFeedbackOptionRow {
  readonly id: string;
  readonly optionNumber: number;
  readonly designLane: string;
  readonly designName: string;
  readonly colorway: string;
  readonly learning: {
    readonly styleLane?: string;
    readonly typographyStyle?: string;
    readonly graphicDensity?: string;
    readonly garmentColor?: string;
    readonly motifs?: readonly string[];
    readonly imageModelKey?: string;
  };
  readonly previewUrl?: string | null;
}

export interface MerchFeedbackBatchRow {
  readonly id: string;
  readonly createdAt: Date;
  readonly chatConversationId: string | null;
  readonly selectedOptionId: string | null;
  readonly options: readonly MerchFeedbackOptionRow[];
}

export interface MerchFeedbackMessageRow {
  readonly conversationId: string;
  readonly role: 'user' | 'assistant';
  readonly content: string;
  readonly createdAt: Date;
}

export interface MerchFeedbackOptionSummary {
  readonly optionNumber: number;
  readonly designLane: string;
  readonly designName: string;
  readonly colorway: string;
  readonly typographyStyle: string | null;
  readonly graphicDensity: string | null;
  readonly motifs: readonly string[];
  readonly imageModelKey: string | null;
  readonly previewUrl: string | null;
}

export type MerchFeedbackOutcome = 'picked' | 'feedback_only';

export interface MerchFeedbackCase {
  readonly id: string;
  readonly generationId: string;
  readonly outcome: MerchFeedbackOutcome;
  readonly chosen: MerchFeedbackOptionSummary | null;
  readonly rejected: readonly MerchFeedbackOptionSummary[];
  readonly artistFeedback: readonly string[];
  readonly createdAt: string;
}

export interface MerchPickRate {
  readonly shown: number;
  readonly picked: number;
  readonly rate: number;
}

export interface MerchPickSummary {
  readonly generations: number;
  readonly picked: number;
  readonly feedbackOnly: number;
  readonly byLane: Readonly<Record<string, MerchPickRate>>;
  readonly byImageModel: Readonly<Record<string, MerchPickRate>>;
  readonly byGarmentColor: Readonly<Record<string, MerchPickRate>>;
}

/** Feedback after this long belongs to a different moment in the chat. */
export const MERCH_FEEDBACK_WINDOW_MS = 30 * 60 * 1000;
/** Most artist messages kept per generation. */
export const MERCH_FEEDBACK_MAX_MESSAGES = 5;
/** Longest artist message kept, in characters. */
export const MERCH_FEEDBACK_MAX_CHARS = 500;

function summarize(option: MerchFeedbackOptionRow): MerchFeedbackOptionSummary {
  return {
    optionNumber: option.optionNumber,
    designLane: option.designLane,
    designName: option.designName,
    colorway: option.colorway,
    typographyStyle: option.learning.typographyStyle ?? null,
    graphicDensity: option.learning.graphicDensity ?? null,
    motifs: [...(option.learning.motifs ?? [])],
    imageModelKey: option.learning.imageModelKey ?? null,
    previewUrl: option.previewUrl ?? null,
  };
}

/**
 * Artist messages that answer one generation: same conversation, after the
 * generation, before the next generation in that conversation, inside the
 * window.
 */
function feedbackFor(
  batch: MerchFeedbackBatchRow,
  nextBatchAt: Date | null,
  messages: readonly MerchFeedbackMessageRow[]
): string[] {
  if (!batch.chatConversationId) return [];
  const start = batch.createdAt.getTime();
  const windowEnd = start + MERCH_FEEDBACK_WINDOW_MS;
  const end = nextBatchAt
    ? Math.min(nextBatchAt.getTime(), windowEnd)
    : windowEnd;
  return messages
    .filter(
      message =>
        message.role === 'user' &&
        message.conversationId === batch.chatConversationId &&
        message.createdAt.getTime() > start &&
        message.createdAt.getTime() < end
    )
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map(message => message.content.trim().slice(0, MERCH_FEEDBACK_MAX_CHARS))
    .filter(text => text.length > 0)
    .slice(0, MERCH_FEEDBACK_MAX_MESSAGES);
}

/**
 * One case per generation the artist reacted to. A generation with neither a
 * pick nor a word back carries no signal and is skipped.
 */
export function buildMerchFeedbackCases(
  batches: readonly MerchFeedbackBatchRow[],
  messages: readonly MerchFeedbackMessageRow[]
): MerchFeedbackCase[] {
  const ordered = [...batches].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime()
  );
  const cases: MerchFeedbackCase[] = [];
  ordered.forEach((batch, index) => {
    const next = ordered
      .slice(index + 1)
      .find(
        later =>
          later.chatConversationId !== null &&
          later.chatConversationId === batch.chatConversationId
      );
    const artistFeedback = feedbackFor(
      batch,
      next?.createdAt ?? null,
      messages
    );
    const options = [...batch.options].sort(
      (a, b) => a.optionNumber - b.optionNumber
    );
    const chosenRow = batch.selectedOptionId
      ? (options.find(option => option.id === batch.selectedOptionId) ?? null)
      : null;
    if (!chosenRow && artistFeedback.length === 0) return;
    cases.push({
      id: `merch-feedback-${batch.id}`,
      generationId: batch.id,
      outcome: chosenRow ? 'picked' : 'feedback_only',
      chosen: chosenRow ? summarize(chosenRow) : null,
      rejected: options
        .filter(option => option.id !== chosenRow?.id)
        .map(summarize),
      artistFeedback,
      createdAt: batch.createdAt.toISOString(),
    });
  });
  return cases;
}

function bump(
  table: Record<string, { shown: number; picked: number }>,
  key: string | null,
  picked: boolean
): void {
  if (!key) return;
  const row = table[key] ?? { shown: 0, picked: 0 };
  row.shown += 1;
  if (picked) row.picked += 1;
  table[key] = row;
}

function withRates(
  table: Record<string, { shown: number; picked: number }>
): Record<string, MerchPickRate> {
  return Object.fromEntries(
    Object.entries(table)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, row]) => [
        key,
        {
          shown: row.shown,
          picked: row.picked,
          rate: row.shown === 0 ? 0 : row.picked / row.shown,
        },
      ])
  );
}

/**
 * Pick rates by lane, image model and garment colour across picked cases:
 * the numbers the generator's defaults and model weights ratchet against.
 */
export function summarizeMerchPicks(
  cases: readonly MerchFeedbackCase[]
): MerchPickSummary {
  const byLane: Record<string, { shown: number; picked: number }> = {};
  const byImageModel: Record<string, { shown: number; picked: number }> = {};
  const byGarmentColor: Record<string, { shown: number; picked: number }> = {};
  for (const item of cases) {
    if (item.outcome !== 'picked' || !item.chosen) continue;
    const shown = [item.chosen, ...item.rejected];
    for (const option of shown) {
      const picked = option === item.chosen;
      bump(byLane, option.designLane, picked);
      bump(byImageModel, option.imageModelKey, picked);
      bump(byGarmentColor, option.colorway, picked);
    }
  }
  return {
    generations: cases.length,
    picked: cases.filter(item => item.outcome === 'picked').length,
    feedbackOnly: cases.filter(item => item.outcome === 'feedback_only').length,
    byLane: withRates(byLane),
    byImageModel: withRates(byImageModel),
    byGarmentColor: withRates(byGarmentColor),
  };
}

export interface MerchFeedbackOptionDbRow
  extends Omit<MerchFeedbackOptionRow, 'previewUrl'> {
  readonly generationBatchId: string;
  readonly mockupUrls: readonly string[];
}

/** Attach each generation's options, with the first mockup as its preview. */
export function groupMerchFeedbackRows(
  batches: readonly Omit<MerchFeedbackBatchRow, 'options'>[],
  options: readonly MerchFeedbackOptionDbRow[]
): MerchFeedbackBatchRow[] {
  return batches.map(batch => ({
    ...batch,
    options: options
      .filter(option => option.generationBatchId === batch.id)
      .map(({ generationBatchId: _batch, mockupUrls, ...option }) => ({
        ...option,
        previewUrl: mockupUrls[0] ?? null,
      })),
  }));
}

/** The miner's output file: when, how far back, pick rates, then the cases. */
export function formatMerchFeedbackReport(
  cases: readonly MerchFeedbackCase[],
  days: number,
  now: Date
): string {
  const summary = summarizeMerchPicks(cases);
  return `${JSON.stringify({ generatedAt: now.toISOString(), days, summary, cases }, null, 2)}\n`;
}
