import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SKILL_MD } from './skill.js';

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
});
