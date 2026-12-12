import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  loadConnection,
  publishConnection,
} from '../../../.github/actions/load-neon-branch/load.mjs';

describe('isolated Neon connections', () => {
  const env = {
    NEON_PROJECT_ID: 'project',
    NEON_API_KEY: 'fixture',
    NEON_BRANCH_ID: 'br-test',
    NEON_SCOPE: 'ci',
    NEON_POOLED: 'true',
    GITHUB_RUN_ID: '123',
    GITHUB_RUN_ATTEMPT: '2',
  };
  const branch = {
    id: 'br-test',
    project_id: 'project',
    name: 'ci-neon-run-123-2',
  };

  it.each([
    ['ci', 'ci-neon-run-123-2', 'true'],
    ['visual', 'visual-regression-123', 'false'],
  ])(
    'loads and masks only the %s job connection',
    async (scope, name, pooled) => {
      const uri =
        'postgresql://neondb_owner:' + 'f%40ke@fixture.neon.tech/neondb';
      const paths = [];
      const url = await loadConnection(
        { ...env, NEON_SCOPE: scope, NEON_POOLED: pooled },
        async (path, options) => {
          paths.push(path);
          expect(options.redirect).toBe('error');
          expect(options.headers.Authorization).toBe('Bearer fixture');
          return Response.json(
            paths.length === 1 ? { branch: { ...branch, name } } : { uri }
          );
        }
      );
      expect(paths[0]).toBe(
        'https://console.neon.tech/api/v2/projects/project/branches/br-test'
      );
      expect(Object.fromEntries(new URL(paths[1]).searchParams)).toEqual({
        branch_id: 'br-test',
        database_name: 'neondb',
        role_name: 'neondb_owner',
        pooled,
      });
      const dir = mkdtempSync(join(tmpdir(), 'ci-neon-'));
      try {
        const output = join(dir, 'output');
        const masks = [];
        publishConnection(url, output, value => masks.push(value));
        expect(masks).toEqual([
          '::add-mask::' + uri.replace('%', '%25'),
          '::add-mask::f%2540ke',
          '::add-mask::f@ke',
        ]);
        expect(readFileSync(output, 'utf8')).toBe('database_url=' + uri + '\n');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  );

  it.each([
    { name: 'main' },
    { name: 'ci-neon-run-123-1' },
    { protected: true },
    { default: true },
    { project_id: 'another' },
    { id: 'br-other' },
  ])(
    'rejects unsafe branch metadata %o before requesting a password',
    async change => {
      let requests = 0;
      await expect(
        loadConnection(env, async () => {
          requests++;
          return Response.json({ branch: { ...branch, ...change } });
        })
      ).rejects.toThrow('isolated Neon branch');
      expect(requests).toBe(1);
    }
  );

  it('fails closed without a branch ID or on an API failure', async () => {
    await expect(
      loadConnection({ ...env, NEON_BRANCH_ID: '' }, () => {
        throw new Error('no request expected');
      })
    ).rejects.toThrow('Invalid Neon branch inputs');
    await expect(
      loadConnection(
        env,
        async () => new Response('private response', { status: 403 })
      )
    ).rejects.toThrow('Neon lookup failed');
  });
});
