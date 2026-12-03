import assert from 'node:assert/strict';
import test from 'node:test';
import { advancePolicy, selectRelease } from './patched-dependency-update.mjs';

function releases(time) {
  return { time, versions: time };
}

test('selects a newer stable release after its policy cooldown', () => {
  const now = Date.parse('2026-11-22T00:00:00Z');
  const published = releases({
    '1.2.4': '2026-11-21T00:00:00Z',
    '1.2.10': '2026-11-22T00:00:00Z',
    '1.3.0': '2026-11-20T00:00:00Z',
    '2.0.0': '2026-11-16T00:00:00Z',
    '3.0.0-beta.1': '2026-11-01T00:00:00Z',
  });
  assert.deepEqual(selectRelease('1.2.3', published, now), {
    to: '1.2.4',
    compatibility: false,
  });
  assert.deepEqual(selectRelease('1.2.4', published, now + 86_400_000), {
    to: '2.0.0',
    compatibility: true,
  });
  assert.equal(selectRelease('2.0.0', published, now), null);
});

test('routes pre-1.0 minor releases through compatibility review', () => {
  const published = releases({ '0.3.0': '2026-11-01T00:00:00Z' });
  assert.deepEqual(
    selectRelease('0.2.3', published, Date.parse('2026-11-08T00:00:00Z')),
    { to: '0.3.0', compatibility: true }
  );
});

test('rekeys a scoped patch and moves only overrides pinned to its old version', () => {
  const manifest = {
    pnpm: {
      patchedDependencies: {
        '@scope/pkg@1.0.0': 'patches/old.patch',
        'unrelated@1.0.0': 'patches/unrelated.patch',
      },
      overrides: {
        '@scope/pkg@0.9.0': '1.0.0',
        'other>@scope/pkg': '1.0.0',
        '@scope/pkg@2.0.0': '2.1.0',
        unrelated: '1.0.0',
      },
    },
  };
  advancePolicy(
    manifest,
    '@scope/pkg@1.0.0',
    '1.1.0',
    'patches/new.patch',
    true
  );
  assert.deepEqual(manifest.pnpm, {
    patchedDependencies: {
      '@scope/pkg@1.1.0': 'patches/new.patch',
      'unrelated@1.0.0': 'patches/unrelated.patch',
    },
    overrides: {
      '@scope/pkg@0.9.0': '1.1.0',
      'other>@scope/pkg': '1.1.0',
      '@scope/pkg@2.0.0': '2.1.0',
      unrelated: '1.0.0',
    },
  });
});

test('pins successive releases of a transitive-only patched package', () => {
  const manifest = {
    pnpm: {
      patchedDependencies: { 'transitive@1.0.0': 'patches/old.patch' },
      overrides: {},
    },
  };
  advancePolicy(
    manifest,
    'transitive@1.0.0',
    '1.0.1',
    'patches/next.patch',
    false
  );
  advancePolicy(
    manifest,
    'transitive@1.0.1',
    '1.0.2',
    'patches/new.patch',
    false
  );
  assert.deepEqual(manifest.pnpm.overrides, { 'transitive@1.0.0': '1.0.2' });
});
