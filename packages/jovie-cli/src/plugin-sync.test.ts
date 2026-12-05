import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SKILL_MD } from './skill.js';

const rootFile = (path: string) =>
  readFileSync(
    fileURLToPath(new URL(`../../../${path}`, import.meta.url)),
    'utf8'
  );

const repoFile = (path: string) =>
  readFileSync(
    fileURLToPath(new URL(`../claude-plugin/${path}`, import.meta.url)),
    'utf8'
  );

describe('Claude plugin', () => {
  it('ships the same skill the CLI installs', () => {
    expect(repoFile('skills/jovie/SKILL.md')).toBe(SKILL_MD);
  });

  it('starts the published CLI and the hosted music server', () => {
    const config = JSON.parse(repoFile('.mcp.json'));
    expect(config.mcpServers.jovie).toEqual({
      command: 'npx',
      args: ['-y', '@jovie/cli', 'mcp'],
    });
    expect(config.mcpServers['jovie-music']).toEqual({
      type: 'http',
      url: 'https://jov.ie/api/music/mcp',
    });
  });

  it('keeps the root skill that Hermes and skill installers read in sync', () => {
    expect(rootFile('skills/jovie/SKILL.md')).toBe(SKILL_MD);
  });

  it('lists the plugin in the repository marketplace', () => {
    const marketplace = JSON.parse(rootFile('.claude-plugin/marketplace.json'));
    const plugin = JSON.parse(repoFile('.claude-plugin/plugin.json'));
    expect(marketplace.name).toBe('jovie');
    expect(marketplace.owner.name).toBe('Jovie Technology Inc.');
    expect(marketplace.plugins).toHaveLength(1);
    expect(marketplace.plugins[0]).toMatchObject({
      name: plugin.name,
      source: './packages/jovie-cli/claude-plugin',
      description: plugin.description,
    });
  });
});
