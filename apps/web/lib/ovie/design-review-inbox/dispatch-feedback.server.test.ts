import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DESIGN_REVIEW_INBOX_CATALOG } from './catalog';
import { dispatchDesignReviewFeedback } from './dispatch-feedback.server';

vi.mock('@/lib/env-server', () => ({
  env: { LINEAR_API_KEY: undefined, JOVIE_BOT_INSTALLATION_ID: '123' },
}));

const rest = vi.fn();

vi.mock('@jovie/api-client', () => ({
  createGitHubClient: vi.fn(() => ({ rest })),
}));

vi.mock('@/lib/github/hud-token.server', () => ({
  resolveJovieBotGithubWriteToken: vi.fn(),
}));

const { resolveJovieBotGithubWriteToken } = await import(
  '@/lib/github/hud-token.server'
);

describe('dispatchDesignReviewFeedback', () => {
  beforeEach(() => {
    vi.mocked(resolveJovieBotGithubWriteToken).mockReset();
    rest.mockReset();
  });

  it('posts a PR comment when Linear is unavailable and bot write token exists', async () => {
    vi.mocked(resolveJovieBotGithubWriteToken).mockResolvedValue('gh-write');
    rest.mockResolvedValue({
      status: 201,
      json: () => ({ html_url: 'https://github.com/c/1' }),
    });
    const item = DESIGN_REVIEW_INBOX_CATALOG[0]!;
    const delivery = await dispatchDesignReviewFeedback({
      item,
      draft: {
        pins: [
          {
            id: 'p1',
            assetDigest: item.contentDigest,
            revision: item.revision,
            x: 0.5,
            y: 0.5,
            note: 'Align rail',
          },
        ],
        strokes: [],
      },
      origin: 'https://ovie.jov.ie',
    });
    expect(delivery.pr).toBe('sent');
    expect(delivery.prCommentUrl).toBe('https://github.com/c/1');
    expect(delivery.linear).toBe('skipped');
    expect(rest).toHaveBeenCalledWith(
      'POST',
      expect.stringContaining('/issues/28180/comments'),
      expect.objectContaining({ body: expect.stringContaining('Align rail') })
    );
  });
});
