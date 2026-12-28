import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const WEB = join(__dirname, '../../..');
const GBRAIN_CLIENT = /['"][^'"]*\/gbrain-client(?:\.server)?['"]/u;
const GBRAIN_CREDENTIAL = /\bGBRAIN_API_KEY\b/u;

/**
 * GBrain holds customers' support mail and Tim's calls. Only operator surfaces
 * may read it. A new reader belongs here only if a customer can never reach it.
 */
const OPERATOR_READERS = [
  'app/hud/wiki/[...slug]/page.tsx',
  'app/hud/wiki/page.tsx',
  'lib/ovie/mcp/tools.ts',
];
const CREDENTIAL_HOLDERS = [
  'components/features/admin/wiki/WikiUnavailableNotice.tsx',
  'lib/env-server-schema.ts',
  'lib/wiki/gbrain-client.ts',
];

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(
      entry =>
        entry.isFile() &&
        /\.tsx?$/u.test(entry.name) &&
        !/\.(?:test|spec|stories)\.tsx?$/u.test(entry.name)
    )
    .map(entry => join(entry.parentPath, entry.name));
}

function matching(pattern: RegExp): string[] {
  return ['app', 'lib', 'components']
    .flatMap(root => sourceFiles(join(WEB, root)))
    .filter(file => pattern.test(readFileSync(file, 'utf8')))
    .map(file => relative(WEB, file).replaceAll('\\', '/'))
    .sort();
}

describe('company brain boundary', () => {
  it('lets only operator surfaces import the GBrain client', () => {
    expect(matching(GBRAIN_CLIENT)).toEqual(OPERATOR_READERS);
  });

  it('keeps the GBrain credential inside the client', () => {
    expect(matching(GBRAIN_CREDENTIAL)).toEqual(CREDENTIAL_HOLDERS);
  });
});
