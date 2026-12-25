import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const workflow = readFileSync(
  resolve(import.meta.dirname, '../../../.github/workflows/npm-publish.yml'),
  'utf8'
);

describe('published CLI public-install smoke', () => {
  it('keeps explicit executable and version failure receipts', () => {
    expect(workflow).toContain(
      'Public @jovie/cli install did not create an executable jovie bin.'
    );
    expect(workflow).toContain(
      'Public @jovie/cli install reported version $installed_version; expected $RELEASE_VERSION.'
    );
  });

  const validator = workflow.match(
    /"\$installed_cli" --help --json \| node --input-type=module -e '\n([\s\S]*?)\n          '/
  )?.[1];

  it.each([
    ['valid help', { content: 'Usage: jovie <command> [options]' }, 0],
    ['unrelated help', { content: 'Usage: other' }, 1],
    ['missing content', {}, 1],
    ['malformed JSON', 'not-json', 1],
  ] as const)('checks %s', (_label, payload, expected) => {
    expect(validator).toBeDefined();
    const input =
      typeof payload === 'string' ? payload : JSON.stringify(payload);
    const result = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', validator!],
      { encoding: 'utf8', input, timeout: 10_000 }
    );
    expect(result.status, result.stdout + result.stderr).toBe(expected);
  });
});
