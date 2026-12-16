import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { validateScreenRegistry } from './screen-certification.mjs';
import {
  loadScreenRegistry,
  SCREEN_REGISTRY,
  SCREEN_REGISTRY_ISSUES,
} from './screen-registry.mjs';

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true });
});

function repo(declarations) {
  const root = mkdtempSync(join(tmpdir(), 'screen-registry-'));
  roots.push(root);
  for (const [path, body] of Object.entries(declarations)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(
      join(root, path),
      typeof body === 'string' ? body : JSON.stringify(body)
    );
  }
  return root;
}

const screen = (id, sources, extra = {}) => ({
  id,
  platform: 'web',
  owner: id,
  sources,
  viewports: ['desktop', 'mobile'],
  ...extra,
});

describe('co-located screen declarations', () => {
  it('derives the live registry with no declaration issues', () => {
    assert.deepEqual([...SCREEN_REGISTRY_ISSUES], []);
    assert.ok(SCREEN_REGISTRY.length > 0);
    assert.deepEqual(validateScreenRegistry(), []);
  });

  it('orders gated before excluded, by platform then id, honouring yieldsTo', () => {
    const root = repo({
      'apps/web/app/b/web.b.screen.json': screen('web.b', [
        'apps/web/app/b/page.tsx',
      ]),
      'apps/web/app/b/web.a.screen.json': screen(
        'web.a',
        ['apps/web/app/b/page.tsx'],
        { yieldsTo: 'web.b' }
      ),
      'apps/ios/X/ios.x.screen.json': {
        ...screen('ios.x', ['apps/ios/X/']),
        platform: 'ios',
        viewports: ['compact'],
      },
      'apps/ios/Y/ios.y.screen.json': {
        ...screen('ios.y', ['apps/ios/Y/']),
        platform: 'ios',
        excluded: true,
        reason: 'out of scope',
      },
      'apps/web/node_modules/pkg/web.z.screen.json': screen('web.z', [
        'apps/web/node_modules/pkg/x',
      ]),
    });
    const { registry, issues } = loadScreenRegistry({ repoRoot: root });
    assert.deepEqual(issues, []);
    assert.deepEqual(
      registry.map(entry => entry.id),
      ['web.b', 'web.a', 'ios.x', 'ios.y']
    );
    assert.equal('yieldsTo' in registry[1], false);
    assert.deepEqual(registry[3], {
      id: 'ios.y',
      platform: 'ios',
      owner: 'ios.y',
      sources: ['apps/ios/Y/'],
      viewports: ['desktop', 'mobile'],
      excluded: true,
      reason: 'out of scope',
    });
  });

  it('fails loudly on bad, misplaced, unknown and overlapping declarations', () => {
    const root = repo({
      'apps/web/app/a/web.a.screen.json': screen('web.a', [
        'apps/web/app/a/page.tsx',
      ]),
      'apps/web/app/a/web.overlap.screen.json': screen('web.overlap', [
        'apps/web/app/a/',
      ]),
      'apps/web/app/c/web.wrong-name.screen.json': screen('web.c', [
        'apps/web/app/c/page.tsx',
      ]),
      'apps/web/app/d/web.d.screen.json': screen('web.d', [
        'apps/web/app/elsewhere/page.tsx',
      ]),
      'apps/web/app/e/web.e.screen.json': screen(
        'web.e',
        ['apps/web/app/e/page.tsx'],
        { route: '/e' }
      ),
      'apps/web/app/f/web.f.screen.json': screen(
        'web.f',
        ['apps/web/app/f/page.tsx'],
        { yieldsTo: 'web.missing' }
      ),
      'apps/web/app/g/web.g.screen.json': '{ not json',
      'apps/web/app/h/web.h.screen.json': screen('web.h', []),
    });
    const { registry, issues } = loadScreenRegistry({ repoRoot: root });
    const has = fragment =>
      assert.ok(
        issues.some(issue => issue.includes(fragment)),
        `${fragment} in ${issues.join('\n')}`
      );
    has('web.wrong-name.screen.json: file name must be web.c.screen.json');
    has('web.d.screen.json: must sit next to its first source');
    has('web.e.screen.json: unknown key route');
    has('yieldsTo names unknown screen web.missing');
    has('web.g.screen.json: invalid JSON');
    has('web.h.screen.json: sources must be a non-empty list');
    has('screens web.a and web.overlap both claim apps/web/app/a/page.tsx');
    assert.deepEqual(
      registry.map(entry => entry.id),
      ['web.a', 'web.f', 'web.overlap']
    );
  });

  it('keeps duplicate ids in the registry so the gate reports them', () => {
    const root = repo({
      'apps/web/app/a/web.dup.screen.json': screen('web.dup', [
        'apps/web/app/a/page.tsx',
      ]),
      'apps/web/app/b/web.dup.screen.json': screen('web.dup', [
        'apps/web/app/b/page.tsx',
      ]),
    });
    const { registry } = loadScreenRegistry({ repoRoot: root });
    assert.ok(
      validateScreenRegistry(registry, { verifySources: false }).includes(
        'duplicate screen id web.dup'
      )
    );
  });

  it('reports an empty registry when no declarations exist', () => {
    const { registry, issues } = loadScreenRegistry({ repoRoot: repo({}) });
    assert.deepEqual(issues, []);
    assert.deepEqual(validateScreenRegistry(registry), [
      'screen registry is empty',
    ]);
  });
});
