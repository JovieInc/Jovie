import { describe, expect, it } from 'vitest';
import {
  buildMerchFeedbackCases,
  MERCH_FEEDBACK_MAX_CHARS,
  MERCH_FEEDBACK_MAX_MESSAGES,
  type MerchFeedbackBatchRow,
  type MerchFeedbackMessageRow,
  type MerchFeedbackOptionRow,
  summarizeMerchPicks,
} from './feedback-cases';

const at = (minutes: number) =>
  new Date(Date.UTC(2026, 11, 17, 20, 0, 0) + minutes * 60_000);

function option(
  batch: string,
  n: number,
  lane: string,
  model: string,
  colorway: string
): MerchFeedbackOptionRow {
  return {
    id: `${batch}-o${n}`,
    optionNumber: n,
    designLane: lane,
    designName: `Design ${n}`,
    colorway,
    learning: {
      typographyStyle: 'serif',
      graphicDensity: 'medium',
      motifs: ['wave'],
      imageModelKey: model,
    },
    previewUrl: null,
  };
}

function batch(
  id: string,
  minutes: number,
  selected: number | null,
  conversation: string | null = 'c1'
): MerchFeedbackBatchRow {
  return {
    id,
    createdAt: at(minutes),
    chatConversationId: conversation,
    selectedOptionId: selected ? `${id}-o${selected}` : null,
    options: [
      option(id, 3, 'graphic', 'recraft', 'navy'),
      option(id, 1, 'typographic', 'flux', 'black'),
      option(id, 2, 'graphic', 'flux', 'navy'),
    ],
  };
}

const say = (
  minutes: number,
  content: string,
  role: 'user' | 'assistant' = 'user',
  conversationId = 'c1'
): MerchFeedbackMessageRow => ({
  conversationId,
  role,
  content,
  createdAt: at(minutes),
});

describe('buildMerchFeedbackCases', () => {
  it('makes a pick case with the chosen option over the other two', () => {
    const [item] = buildMerchFeedbackCases([batch('b1', 0, 2)], []);
    expect(item.outcome).toBe('picked');
    expect(item.chosen?.optionNumber).toBe(2);
    expect(item.rejected.map(r => r.optionNumber)).toEqual([1, 3]);
    expect(item.id).toBe('merch-feedback-b1');
  });

  it('keeps artist words that answer the generation, in order', () => {
    const [item] = buildMerchFeedbackCases(
      [batch('b1', 0, null)],
      [
        say(5, '  make it darker  '),
        say(2, 'no script fonts'),
        say(3, 'assistant text', 'assistant'),
        say(4, 'other chat', 'user', 'c2'),
        say(-1, 'before the generation'),
        say(45, 'outside the window'),
      ]
    );
    expect(item.outcome).toBe('feedback_only');
    expect(item.chosen).toBeNull();
    expect(item.rejected).toHaveLength(3);
    expect(item.artistFeedback).toEqual(['no script fonts', 'make it darker']);
  });

  it('stops feedback at the next generation in the same chat', () => {
    const cases = buildMerchFeedbackCases(
      [batch('b2', 10, 1), batch('b1', 0, null)],
      [say(4, 'too busy'), say(12, 'this one')]
    );
    expect(cases.map(c => c.generationId)).toEqual(['b1', 'b2']);
    expect(cases[0].artistFeedback).toEqual(['too busy']);
    expect(cases[1].artistFeedback).toEqual(['this one']);
  });

  it('skips generations with no pick and no words back', () => {
    expect(buildMerchFeedbackCases([batch('b1', 0, null, null)], [])).toEqual(
      []
    );
  });

  it('caps the number and length of kept messages', () => {
    const long = 'x'.repeat(MERCH_FEEDBACK_MAX_CHARS + 50);
    const [item] = buildMerchFeedbackCases(
      [batch('b1', 0, null)],
      Array.from({ length: 8 }, (_, i) => say(i + 1, i === 0 ? long : `m${i}`))
    );
    expect(item.artistFeedback).toHaveLength(MERCH_FEEDBACK_MAX_MESSAGES);
    expect(item.artistFeedback[0]).toHaveLength(MERCH_FEEDBACK_MAX_CHARS);
  });
});

describe('summarizeMerchPicks', () => {
  it('counts shown and picked by lane, model and colour', () => {
    const cases = buildMerchFeedbackCases(
      [batch('b1', 0, 2), batch('b2', 60, 3), batch('b3', 120, null)],
      [say(121, 'none of these')]
    );
    const summary = summarizeMerchPicks(cases);
    expect(summary).toMatchObject({
      generations: 3,
      picked: 2,
      feedbackOnly: 1,
    });
    expect(summary.byLane.graphic).toEqual({ shown: 4, picked: 2, rate: 0.5 });
    expect(summary.byLane.typographic).toEqual({
      shown: 2,
      picked: 0,
      rate: 0,
    });
    expect(summary.byImageModel.recraft).toEqual({
      shown: 2,
      picked: 1,
      rate: 0.5,
    });
    expect(summary.byGarmentColor.navy).toEqual({
      shown: 4,
      picked: 2,
      rate: 0.5,
    });
  });
});
