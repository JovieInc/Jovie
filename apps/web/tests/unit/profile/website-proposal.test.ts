import { describe, expect, it } from 'vitest';
import { buildSystemPrompt } from '@/lib/chat/system-prompt';
import { classifyIntent } from '@/lib/intent-detection';
import { websiteProposal } from '@/lib/intent-detection/handlers/link-add';

describe('website confirmation in chat', () => {
  it('requires confirmation without passing Spotify metrics to the model', () => {
    const prompt = buildSystemPrompt(
      {
        displayName: 'Lune aux Pins',
        username: 'luneauxpins',
        bio: 'A duo from Montréal. With 7,654,321 Spotify followers, the band tours abroad.',
        genres: ['folk'],
        spotifyFollowers: 7_654_321,
        spotifyPopularity: 93,
        profileViews: 342,
        hasSocialLinks: false,
        hasMusicLinks: true,
        tippingStats: {
          tipClicks: 0,
          tipsSubmitted: 0,
          totalReceivedCents: 0,
          monthReceivedCents: 0,
        },
      },
      [],
      {
        aiCanUseTools: true,
        aiWeeklyMessageLimit: 10,
        now: new Date('2026-12-01T00:00:00Z'),
      }
    );
    expect(prompt).toContain('use proposeSocialLink');
    expect(prompt).toContain(
      'Never say a link was added without a confirmed save'
    );
    expect(prompt).toContain('A duo from Montréal.');
    expect(prompt).toContain('342');
    expect(prompt).not.toMatch(/7[,\s.]?654[,\s.]?321|7\.7M|\b93\b/);
  });

  it('offers a review card, not a save receipt, to a manager using the selected artist login', () => {
    const intent = classifyIntent('Add my shop https://boutique.example/été');
    const proposal = websiteProposal(intent, 'page-2', 'turn-5');
    expect(proposal).toMatchObject({
      toolName: 'proposeSocialLink',
      uiHint: 'artifact',
      output: {
        platform: { id: 'website' },
        normalizedUrl: 'https://boutique.example/%C3%A9t%C3%A9',
        originalUrl: 'https://boutique.example/été',
      },
    });
    expect(proposal?.output).not.toHaveProperty('receipt');
    expect(websiteProposal(intent, null, 'turn-5')).toBeNull();
  });

  it.each(['Add http://shop.example', 'Remove my website', 'Add my Instagram'])(
    'keeps %s out of the website save flow',
    message => {
      expect(
        websiteProposal(classifyIntent(message), 'page-2', 'turn-6')
      ).toBeNull();
    }
  );
});
