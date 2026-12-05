import { describe, expect, it, vi } from 'vitest';
import { GET as getLlmsFull } from '@/app/llms-full.txt/route';
import { auditLlmsTxtStructure } from '@/lib/seo/agent-site-readiness';

vi.mock('@/constants/app', () => ({
  APP_NAME: 'Jovie',
  BASE_URL: 'https://jov.ie',
  LEGAL_ENTITY_NAME: 'Jovie Technology Inc.',
}));

const { GET } = await import('./route');

describe('GET /llms.txt', () => {
  it('returns 200 plain text with when-to-use guidance and canonical developer resources', async () => {
    const res = GET();
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/plain');
    expect(body).toContain('### When to use Jovie');
    expect(body).toContain(
      'Look up a claimable public profile for work, links, and identity at https://jov.ie/{username}'
    );
    expect(body).toContain('GET https://jov.ie/api/v1/{username}');
    expect(body).toContain('GET https://jov.ie/api/v1');
    expect(body).toContain('https://jov.ie/developers');
    expect(body).toContain('https://jov.ie/cli');
    expect(body).toContain('npm install --global @jovie/cli');
    expect(body).toContain('[Jovie API docs](https://jov.ie/developers)');
    expect(body).toContain(
      '[Jovie OpenAPI 3.1 spec](https://jov.ie/api/v1/openapi.json)'
    );
    expect(body).toContain('active v1 lifecycle boundary');
    expect(body).toContain(
      '[API versioning and deprecation policy](https://jov.ie/api-versioning)'
    );
    expect(body).toContain('https://jov.ie/{username}/llms.txt');
    expect(body).toContain('https://jov.ie/{username}/{slug}');
    expect(body).toContain('https://jov.ie/llms-full.txt');
    expect(body).toContain('https://jov.ie/openapi.json');
    expect(body).toContain('https://jov.ie/api/v1/openapi.json');
    expect(body).toContain(
      'Owner-only MCP tools require authenticated profile ownership and explicit confirmation for writes.'
    );
    expect(body).toContain(
      '[Founder-only Ovie control](https://jov.ie/api/ovie/mcp): Restricted OAuth 2.1 MCP with scopes `ovie:read, ovie:write`.'
    );
    expect(body).toContain(
      'https://jov.ie/.well-known/oauth-protected-resource/api/ovie/mcp'
    );
    expect(body).toContain(
      'https://jov.ie/.well-known/oauth-authorization-server/api/ovie/oauth'
    );
  });

  it.each([
    ['concise', GET],
    ['full', getLlmsFull],
  ] as const)(
    'publishes %s usage context before llms.txt v2.1 link sections',
    async (_name, get) => {
      const body = await get().text();
      const failed = auditLlmsTxtStructure(body).filter(
        check => check.status === 'failed'
      );
      expect(failed).toEqual([]);
      expect(body).toMatch(/^# Jovie[^\n]*\n\n> /);

      const [context, ...sections] = body.split(/^## /mu);
      expect(context).toContain('### When to use Jovie');
      expect(sections.length).toBeGreaterThan(1);
      for (const section of sections) {
        const [heading, ...links] = section.trim().split('\n').filter(Boolean);
        expect(links.length, heading).toBeGreaterThan(0);
        for (const link of links) {
          expect(link, heading).toMatch(
            /^- \[.+\]\(https:\/\/[^{}\s)]+\)(?:: .+)?$/u
          );
        }
      }

      for (const target of [
        'https://jov.ie/developers#api-authentication',
        'https://jov.ie/developers#rate-limits',
        'https://jov.ie/api/v1/openapi.json',
        'https://jov.ie/api/v1/tim',
        'https://jov.ie/developers/agents',
        'https://jov.ie/cli#javascript-client',
      ]) {
        expect(body).toContain(`](${target}):`);
      }
    }
  );

  it('keeps public developer access read-only and does not invent extra surfaces', async () => {
    const body = await GET().text();

    expect(body).toContain(
      'The public profile API and anonymous MCP tools are read-only'
    );
    expect(body).toContain('/api/mcp/{username}');
    expect(body).toContain(
      'The manifest lists owner-only merch and video tools that require authenticated ownership.'
    );
    expect(body).not.toContain('Instagram: @meetjovie');
    expect(body).toContain('scopes `ovie:read, ovie:write`');
    expect(body).not.toMatch(/public profile API access.*write/i);
    expect(body).not.toMatch(/MCP server for Jovie/i);
  });
  it('exposes canonical offer truth and the decision-gated attribution handoff', async () => {
    const body = await GET().text();
    expect(body).toContain('$12/mo');
    expect(body).toContain('Self-serve');
    expect(body).not.toContain('Limited access');
    expect(body).toContain('/api/acquisition/agent-handoff');
    expect(body).toContain('requires human purchase confirmation');
  });
});
