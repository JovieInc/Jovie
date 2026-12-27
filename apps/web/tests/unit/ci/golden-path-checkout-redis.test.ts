import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load as parseYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { selectRedisStore } from '@/lib/redis-store';

type Step = { id?: string; run?: string; if?: string };

const workflow = parseYaml(
  readFileSync(
    resolve(
      import.meta.dirname,
      '../../../../../.github/workflows/golden-path.yml'
    ),
    'utf8'
  )
) as { jobs: Record<string, { steps: Step[] }> };
const steps = workflow.jobs['ci-golden-path'].steps;
const journeyIndex = steps.findIndex(step => step.id === 'canonical_journey');
const beforeServers = steps[journeyIndex]?.run?.split(/^PORT=/m, 1)[0] ?? '';
const serverEnv = Object.fromEntries(
  [...beforeServers.matchAll(/^export (\w+)=(\S+)$/gm)].map(match => [
    match[1],
    match[2],
  ])
);

describe('Golden Path checkout lock', () => {
  it('gives both servers a store that can hold the lock', () => {
    // On the in-memory store the lock refuses every checkout with a 500.
    expect(selectRedisStore(serverEnv).kind).toBe('local-redis');
    expect(beforeServers).not.toMatch(/^\s*export UPSTASH_REDIS_REST_/m);
  });

  it('starts a digest-pinned, loopback-only Redis before the journey', () => {
    const { port } = new URL(serverEnv.REDIS_URL ?? 'redis://missing');
    const redisIndex = steps.findIndex(step =>
      step.run?.includes(`--publish 127.0.0.1:${port}:6379`)
    );
    const redis = steps[redisIndex];

    expect(redis?.run).toMatch(/redis@sha256:[0-9a-f]{64}/);
    expect(redis?.run).toContain('redis-cli ping');
    expect(redis).not.toHaveProperty('if');
    expect(redis).not.toHaveProperty('continue-on-error');
    expect(redisIndex).toBeLessThan(journeyIndex);
  });
});
