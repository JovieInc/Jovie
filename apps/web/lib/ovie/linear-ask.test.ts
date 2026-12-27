import { describe, expect, it } from 'vitest';
import { LINEAR_ASK_BODY_MAX_LENGTH } from '@/lib/hud/linear-issue-body';
import {
  linearAnswerComment,
  parseLinearAsk,
  summarizeLinearAskBody,
} from './linear-ask';

describe('parseLinearAsk', () => {
  it('lifts the options line out of the body', () => {
    expect(
      parseLinearAsk(
        'Sign in to Supabase.\n\noptions:  Signed in | Restarted it myself \nWhy: gbrain is slow.'
      )
    ).toEqual({
      body: 'Sign in to Supabase.\n\nWhy: gbrain is slow.',
      options: ['Signed in', 'Restarted it myself'],
    });
  });

  it('drops empty, duplicate and oversized options and caps at four', () => {
    const long = 'x'.repeat(41);
    expect(
      parseLinearAsk(`Options: A | | A | ${long} | B | C | D | E`).options
    ).toEqual(['A', 'B', 'C', 'D']);
  });

  it('keeps the full text for the Inbox and shortens it for Home', () => {
    expect(parseLinearAsk(null)).toEqual({ body: '', options: [] });
    const body = parseLinearAsk('y'.repeat(5000)).body;
    expect(body).toHaveLength(5000);
    expect(summarizeLinearAskBody(body)).toHaveLength(600);
    expect(summarizeLinearAskBody(body).endsWith('…')).toBe(true);
    expect(parseLinearAsk('y'.repeat(50_000)).body).toHaveLength(
      LINEAR_ASK_BODY_MAX_LENGTH
    );
  });

  it('keeps image-bearing pen-draft bodies intact', () => {
    const draft = `![frame](https://uploads.linear.app/asset/abc.png)\n\n${'detail '.repeat(200)}`;
    const parsed = parseLinearAsk(draft);
    expect(parsed.body).toContain('uploads.linear.app');
    expect(parsed.body.endsWith('…')).toBe(false);
  });

  it('writes an attributable one-line answer comment', () => {
    expect(linearAnswerComment('  OK ')).toBe('Answered in Ovie: OK');
  });
});
