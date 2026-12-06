import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveMonorepoPath } from '../filesystem-paths';
import {
  buildAgentSkillsIndex,
  buildAiCatalog,
  buildApiCatalog,
  buildMcpServerCard,
  buildPoppyManifest,
  getAgentSkills,
  skillDigest,
} from './discovery';

const ORIGIN = 'https://jov.ie';

describe('agent discovery documents', () => {
  it('skills index digests match the served SKILL.md bytes', async () => {
    const index = await buildAgentSkillsIndex(ORIGIN);
    const skills = await getAgentSkills();
    expect(index.$schema).toBe(
      'https://schemas.agentskills.io/discovery/0.2.0/schema.json'
    );
    expect(index.skills).toHaveLength(skills.length);
    for (const entry of index.skills) {
      const skill = skills.find(item => item.name === entry.name);
      expect(skill).toBeDefined();
      expect(entry.digest).toBe(skillDigest(skill!.body));
      expect(entry.digest).toMatch(/^sha256:[0-9a-f]{64}$/);
      expect(entry.url).toBe(
        `${ORIGIN}/.well-known/agent-skills/${entry.name}/SKILL.md`
      );
      expect(entry.name).toMatch(/^[a-z0-9-]+$/);
    }
  });

  it('serves and advertises the canonical Jovie CLI skill bytes', async () => {
    const { GET, generateStaticParams } = await import(
      '../../app/.well-known/agent-skills/[name]/SKILL.md/route'
    );
    const canonical = readFileSync(
      resolveMonorepoPath('skills', 'jovie', 'SKILL.md')
    );
    const entry = (await buildAgentSkillsIndex(ORIGIN)).skills.find(
      skill => skill.name === 'jovie'
    );
    expect(await generateStaticParams()).toContainEqual({ name: 'jovie' });
    expect(entry?.url).toBe(
      `${ORIGIN}/.well-known/agent-skills/jovie/SKILL.md`
    );
    if (!entry) throw new Error('Jovie CLI skill is missing from the index');
    const response = await GET(new Request(entry.url), {
      params: Promise.resolve({ name: 'jovie' }),
    });
    expect(response.status).toBe(200);
    const bytes = Buffer.from(await response.arrayBuffer());
    expect(bytes).toEqual(canonical);
    expect(entry.digest).toBe(
      `sha256:${createHash('sha256').update(bytes).digest('hex')}`
    );
  });

  it('every skill body starts with matching frontmatter', async () => {
    for (const skill of await getAgentSkills()) {
      expect(skill.body.startsWith(`---\nname: ${skill.name}\n`)).toBe(true);
    }
  });

  it('api catalog is an RFC 9727 linkset with service-desc and service-doc', () => {
    const { linkset } = buildApiCatalog(ORIGIN);
    expect(linkset.length).toBeGreaterThan(0);
    for (const entry of linkset) {
      expect(entry.anchor).toMatch(/^https:\/\/jov\.ie\//);
      expect(entry['service-desc'][0].href).toMatch(/^https:\/\/jov\.ie\//);
      expect(entry['service-doc'][0].href).toMatch(/^https:\/\/jov\.ie\//);
    }
  });

  it('server card names the live anonymous MCP endpoint and requires no auth', () => {
    const card = buildMcpServerCard(ORIGIN);
    expect(card.serverInfo.name).toBe('jovie-music-identity');
    expect(card.transport.endpoint).toBe(`${ORIGIN}/api/music/mcp`);
    expect(card.authentication.required).toBe(false);
    expect(card.tools.map(tool => tool.name).sort()).toEqual([
      'fetch',
      'resolve',
      'search',
    ]);
  });

  it('ARD entries carry url and never inline data', () => {
    const catalog = buildAiCatalog(ORIGIN);
    expect(catalog.entries.length).toBeGreaterThan(0);
    for (const entry of catalog.entries) {
      expect(entry.identifier).toMatch(/^urn:air:jov\.ie:/);
      expect(entry.url).toMatch(/^https:\/\/jov\.ie\//);
      expect('data' in entry).toBe(false);
      expect(entry.representativeQueries.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('poppy manifest declares the organization and no sessions', () => {
    const manifest = buildPoppyManifest();
    expect(manifest.organization.domain).toBe('jov.ie');
    expect(Object.keys(manifest)).toEqual([
      'protocol_version',
      'organization',
      'web',
    ]);
    expect(manifest.web).toEqual({});
  });
});
