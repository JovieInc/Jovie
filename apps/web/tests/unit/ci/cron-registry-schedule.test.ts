import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

it.each(['vercel.json', '../../vercel.json'])(
  'keeps automated playlist generation out of %s and the API',
  configPath => {
    const route = '/api/cron/generate-playlist';
    const config = JSON.parse(readFileSync(configPath, 'utf8')) as {
      crons: { path: string }[];
    };
    expect(config.crons.map(cron => cron.path)).not.toContain(route);
    expect(existsSync(`app${route}/route.ts`)).toBe(false);
  }
);

/**
 * docs/CRON_REGISTRY.md said a privacy purge ran every night. Nothing
 * scheduled it, and the privacy register repeated the claim. The table and the
 * real schedule must be the same list.
 */
it('lists exactly the jobs Vercel runs, at the times it runs them', () => {
  const web = process.cwd();
  const scheduled = (
    JSON.parse(readFileSync(path.join(web, 'vercel.json'), 'utf8')) as {
      crons: { path: string; schedule: string }[];
    }
  ).crons.map(cron => `${cron.path} ${cron.schedule}`);

  const registry = readFileSync(
    path.join(web, '..', '..', 'docs', 'CRON_REGISTRY.md'),
    'utf8'
  );
  const documented = [
    ...registry.matchAll(/^\| `(\/api\/cron\/[^`]+)` \| `([^`]+)` \|/gm),
  ].map(([, route, schedule]) => `${route} ${schedule}`);

  expect(scheduled.length).toBeGreaterThan(0);
  expect(documented.sort()).toEqual(scheduled.sort());
});
