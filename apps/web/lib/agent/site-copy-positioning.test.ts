import { describe, expect, it } from 'vitest';
import { GET as getLlmsTxt } from '@/app/llms.txt/route';
import { COMPANY_IDENTITY } from '@/data/companyIdentity';
import { HOMEPAGE_EDITORIAL_COPY } from '@/data/homepageEditorialCopy';
import {
  buildHomepageMarkdown,
  buildNotFoundMarkdown,
} from '@/lib/agent/homepage-markdown';
import { buildSiteLlmsGuidance } from '@/lib/agent/site-llms-guidance';

const ARTIST_ONLY_FRAMING = [
  /independent-artist/i,
  /Artist Workflows/,
  /Artist release smart links/,
  /public artist API/i,
  /per-artist/i,
  /\bfans?\b/i,
  /\bvisitors?\b/i,
  /what the web says about you/i,
] as const;

function expectCreatorPositioning(body: string): void {
  for (const pattern of ARTIST_ONLY_FRAMING) {
    expect(body).not.toMatch(pattern);
  }
  expect(body).toContain('audience');
  expect(body).not.toMatch(/\bAI\b.*generally available/i);
}

describe('agent-facing site copy positioning (JOV-7638 follow-up)', () => {
  it('keeps /llms.txt on the shared creator identity', async () => {
    const body = await getLlmsTxt().text();

    expectCreatorPositioning(body);
    expect(body).toContain(COMPANY_IDENTITY.definition);
    expect(body).toContain('### Public Profile');
    expect(body).toContain('### Release workflows');
    expect(body).toContain(
      'Audience notifications, advanced analytics, and release planning require enrolled access'
    );
    expect(body).toContain(
      'AI-assistant capabilities are in limited testing with enrolled access'
    );
    expect(body).toContain('https://jov.ie/{username}/{slug}');
    expect(body).toContain('GET https://jov.ie/api/v1/{username}');
    expect(body).toContain('https://jov.ie/api/mcp/{username}');
  });

  it('describes public jobs for a creator profile and keeps the read-only boundary', () => {
    const body = buildSiteLlmsGuidance();

    expectCreatorPositioning(body);
    expect(body).toContain(
      'Look up a claimable public profile for work, links, and identity at https://jov.ie/{username}'
    );
    expect(body).toContain(
      'Route the audience to the correct streaming platform for a specific release via a smart link at https://jov.ie/{username}/{slug}'
    );
    expect(body).toContain('https://jov.ie/api/v1/{username}');
    expect(body).toContain('https://jov.ie/api/mcp/{username}');
    expect(body).toContain('https://jov.ie/{username}/llms.txt');
    expect(body).toContain(
      'The public profile API and anonymous MCP tools are read-only'
    );
  });

  it('leads the homepage markdown with the hero headline, then the general identity and the chapters', () => {
    const body = buildHomepageMarkdown();

    expectCreatorPositioning(body);
    const { hero, profile, releases, claim, invite } = HOMEPAGE_EDITORIAL_COPY;
    const markdownSubhead = hero.subhead.replace(
      /\byour fans\b/i,
      'your audience'
    );
    expect(body.startsWith(`# ${hero.headline}`)).toBe(true);
    expect(body).toContain(markdownSubhead);
    expect(body).not.toContain('growth loops with your fans');
    expect(body.indexOf(COMPANY_IDENTITY.definition)).toBeGreaterThan(
      body.indexOf(markdownSubhead)
    );
    for (const chapter of [profile, releases, claim]) {
      expect(body).toContain(`## ${chapter.headline}`);
    }
    // Signup is open: the close links to signup, never to the waitlist.
    expect(body).not.toContain(invite.headline);
    expect(body).not.toContain('/waitlist');
    expect(body).toMatch(/https:\/\/jov\.ie\/start\?/u);
    expect(body).not.toContain('All your music');
    expect(body).not.toContain('Connect your music');
  });

  it('names the public profile API on the markdown 404 without artist-only framing', () => {
    const body = buildNotFoundMarkdown();

    expect(body).toContain(
      'Public profile API: https://jov.ie/api/v1/{username}'
    );
    expect(body).not.toMatch(/public artist API/i);
    expect(body).not.toMatch(/\bfans?\b/i);
    expect(body).not.toMatch(/\bvisitors?\b/i);
  });
});
