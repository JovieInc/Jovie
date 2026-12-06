import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  selectGoldenPathArtist,
  teardownGoldenPathRun,
} from '../../e2e/helpers/claim-dogfood-fixtures';

// One Neon branch per CI run is shared by every lane that lists
// golden-path.spec.ts (E2E Smoke, Extended Smoke, Golden Path). The smoke
// lanes skip the journey under the auth bypass, but a database-wide teardown
// in their afterAll still cleared the live Golden Path claim's spotify_id
// mid-journey (run 44989864792: Extended Smoke started golden-path.spec.ts at
// 05:44:46.37, Golden Path read spotifyArtistId null at 05:44:47.04).

type Query = { text: string; values: unknown[] };

function fakeSql() {
  const queries: Query[] = [];
  const sql = vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => {
    queries.push({ text: strings.join('?'), values });
    return Promise.resolve([]);
  });
  return { queries, sql };
}

describe('Golden Path teardown scope', () => {
  it('selects different unbound artists without sweeping either Preview track', async () => {
    const { queries, sql } = fakeSql();
    const db = sql as unknown as Parameters<typeof selectGoldenPathArtist>[0];
    const [paid, controls] = await Promise.all([
      selectGoldenPathArtist(db, 'paid'),
      selectGoldenPathArtist(db, 'controls'),
    ]);
    expect(paid.id).not.toBe(controls.id);
    expect(queries).toHaveLength(2);
    expect(queries.every(query => query.text.includes('SELECT 1'))).toBe(true);
  });
  it('touches nothing when this run created no identity', async () => {
    const { queries, sql } = fakeSql();
    await teardownGoldenPathRun(
      sql as unknown as Parameters<typeof teardownGoldenPathRun>[0],
      []
    );
    expect(queries).toEqual([]);
  });

  it.each([
    'gp-abc+e2e@test.jovie.com',
    'browse-ready+synthetic-prodcert-owned-run@jov.ie',
  ])('releases and unpublishes only this run identity: %s', async email => {
    const { queries, sql } = fakeSql();
    const emails = [email];
    await teardownGoldenPathRun(
      sql as unknown as Parameters<typeof teardownGoldenPathRun>[0],
      emails
    );
    expect(queries).toHaveLength(1);
    const [query] = queries;
    expect(query?.text).toContain('spotify_id = NULL');
    expect(query?.text).toContain('is_public = false');
    expect(query?.text).toContain('email = ANY(');
    expect(query?.text).not.toMatch(/\bLIKE\b/i);
    expect(query?.values).toEqual([emails]);
  });

  it('golden-path.spec.ts teardown is scoped to its own run', () => {
    const spec = readFileSync(
      resolve(__dirname, '../../e2e/golden-path.spec.ts'),
      'utf8'
    );
    const afterAll = spec.match(/test\.afterAll\([\s\S]*?\n {2}\}\);/)?.[0];
    expect(afterAll, 'golden-path.spec.ts afterAll').toBeTruthy();
    expect(afterAll).toContain('teardownGoldenPathRun(');
    expect(afterAll).not.toContain('releaseGoldenPathTestBindings(');
    expect(afterAll).not.toContain('unpublishGoldenPathTestProfiles(');
    expect(afterAll).toContain(
      'isPreviewCertification() && !previewFixturesReady'
    );
    expect(afterAll?.indexOf('!previewFixturesReady')).toBeLessThan(
      afterAll?.indexOf('neon(process.env.DATABASE_URL)') ?? -1
    );
    expect(afterAll).toMatch(
      /const cleanup = async \(\) => \{[\s\S]*teardownGoldenPathRun\([\s\S]*finally[\s\S]*cleanupPreviewGoldenPathInvitations\([\s\S]*\n {4}\};/
    );
    expect(afterAll).toMatch(
      /const emails = \[\.\.\.GOLDEN_PATH_RUN_EMAILS\];/
    );
    expect(afterAll).toContain(
      'await teardownGoldenPathRun(teardownSql, emails)'
    );
    expect(afterAll).toMatch(
      /await proveClaimReset\(\s*process.env.DATABASE_URL,\s*emails,\s*cleanup\s*\)/
    );
    // Every generated journey identity is recorded for teardown.
    expect(spec).toMatch(
      /const email = freshGoldenPathEmail\(\);\n\s*GOLDEN_PATH_RUN_EMAILS\.add\(email\);/
    );
  });
});
