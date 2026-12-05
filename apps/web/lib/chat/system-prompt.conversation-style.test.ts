import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { lintVoice } from '@/lib/chat/voice-lint';
import {
  CONVERSATION_STYLE_EXAMPLES,
  CONVERSATION_STYLE_SECTION,
} from '@/prompts/system/conversation-style';

describe('conversation style section', () => {
  it.each(Object.entries(CONVERSATION_STYLE_EXAMPLES))(
    'good example %s passes the Jovie voice lint',
    (_name, text) => {
      expect(lintVoice(text).violations).toEqual([]);
      expect(CONVERSATION_STYLE_SECTION).toContain(text);
    }
  );

  it('is wired into the app chat prompt ahead of the voice guardrails', async () => {
    const { buildSystemPrompt } = await import('@/lib/chat/system-prompt');
    const prompt = buildSystemPrompt(
      {
        displayName: 'Test Artist',
        username: 'testartist',
        bio: null,
        genres: [],
        spotifyFollowers: null,
        spotifyPopularity: null,
        profileViews: 0,
        hasSocialLinks: false,
        hasMusicLinks: false,
        tippingStats: {
          tipClicks: 0,
          tipsSubmitted: 0,
          totalReceivedCents: 0,
          monthReceivedCents: 0,
        },
      },
      [],
      { aiCanUseTools: true, aiWeeklyMessageLimit: 100 }
    );
    const style = prompt.indexOf('## How Jovie Talks');
    expect(style).toBeGreaterThan(-1);
    expect(style).toBeLessThan(prompt.indexOf('## Voice (CRITICAL)'));
  });
});
