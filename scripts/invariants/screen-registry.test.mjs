import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { spawnSync } from '../lib/child-process.mjs';
import {
  evaluateChangedScreens,
  runScreenCertification,
  validateScreenRegistry,
} from './screen-certification.mjs';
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

describe('public documentation screen declarations', () => {
  const HEAD = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  it('registers the public developer guide for changed-surface certification', () => {
    const source = 'apps/web/app/(marketing)/developers/page.tsx';
    const screen = SCREEN_REGISTRY.find(entry => entry.id === 'web.developers');

    assert.deepEqual(screen, {
      id: 'web.developers',
      design: 'none',
      platform: 'web',
      owner: 'developer-documentation',
      sources: [source],
      viewports: ['desktop', 'mobile'],
    });

    const result = evaluateChangedScreens({
      changedFiles: [{ path: source, status: 'A' }],
      headSha: HEAD,
    });
    assert.deepEqual(result.issues, []);
    assert.deepEqual(result.changedScreens, [
      { id: 'web.developers', verdict: 'evidence-required', findings: [] },
    ]);
  });

  it('registers the public API versioning policy for changed-surface certification', () => {
    const source = 'apps/web/app/(marketing)/api-versioning/page.tsx';
    const screen = SCREEN_REGISTRY.find(
      entry => entry.id === 'web.api-versioning-policy'
    );

    assert.deepEqual(screen, {
      id: 'web.api-versioning-policy',
      design: 'none',
      platform: 'web',
      owner: 'api-versioning-policy',
      sources: [source],
      viewports: ['desktop', 'mobile'],
    });

    const result = evaluateChangedScreens({
      changedFiles: [{ path: source, status: 'A' }],
      headSha: HEAD,
    });
    assert.deepEqual(result.issues, []);
    assert.deepEqual(result.changedScreens, [
      {
        id: 'web.api-versioning-policy',
        verdict: 'evidence-required',
        findings: [],
      },
    ]);
  });
});

describe('page design registration', () => {
  const oldPage = 'apps/web/app/legacy/page.tsx';
  const baselinePath = 'scripts/invariants/screen-design.baseline.json';
  const layoutsPath = 'docs/design-system/layouts.json';

  /** @type {[string, string | null, string | undefined, RegExp | null][]} */
  const cases = [
    ['new page without design', 'page.tsx', undefined, /must declare a design/],
    ['new page with none', 'page.tsx', 'none', /new page.*cannot use "none"/],
    ['unknown layout', 'page.tsx', 'imaginary', /unknown design layout/],
    [
      'layout without a picture',
      'page.tsx',
      'marketing',
      /missing approved picture/,
    ],
    [
      'new HTML answer',
      'api/answer/route.ts',
      undefined,
      /route\.ts.*must declare a design/,
    ],
    ['hand-raised baseline', null, 'none', /baseline has grown/],
    ['edited legacy page', null, 'none', null],
    ['retired legacy debt', null, 'marketing', null],
  ];
  for (const [name, newFile, design, expected] of cases) {
    it(name, () => {
      const repo = mkdtempSync(join(tmpdir(), 'screen-design-'));
      const write = (path, contents) => {
        mkdirSync(dirname(join(repo, path)), { recursive: true });
        writeFileSync(
          join(repo, path),
          typeof contents === 'string' ? contents : JSON.stringify(contents)
        );
      };
      const git = (...args) => {
        const result = spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
        assert.equal(result.status, 0, result.stderr);
        return result.stdout.trim();
      };
      try {
        git('init', '-q');
        const commit = () => {
          git('add', '.');
          git(
            '-c',
            'user.name=Test',
            '-c',
            'user.email=test@example.com',
            'commit',
            '-qm',
            'fixture'
          );
        };
        const workflow = { path: '.github/workflows/sweep.yml' };
        write(workflow.path, 'on:\n  push:\n    branches: [main]\n');
        const baseline = { total: 1, pages: [oldPage] };
        write(baselinePath, baseline);
        write(oldPage, 'old');
        commit();
        const base = git('rev-parse', 'HEAD');
        const path = newFile && `apps/web/app/${newFile}`;
        if (path)
          write(
            path,
            path.endsWith('route.ts')
              ? "new Response('<h1>Done</h1>', {headers: {'Content-Type': 'text/html'}})"
              : 'new'
          );
        write(oldPage, 'edited');
        if (name === 'hand-raised baseline')
          write(baselinePath, {
            total: 2,
            pages: [oldPage, 'apps/web/app/extra/page.tsx'],
          });
        if (name !== 'layout without a picture')
          write('docs/mock.png', 'fixture');
        write('docs/design-system/states.json', {});
        write(layoutsPath, {
          marketing: {
            picture: 'docs/mock.png',
            approvedBy: 'Tim',
            approvedAt: '2026-12-25',
            states: ['default'],
          },
        });
        commit();
        const registry = [
          ...SCREEN_REGISTRY,
          {
            id: 'web.design-fixture',
            platform: 'web',
            owner: 'fixture',
            viewports: ['desktop', 'mobile'],
            sources: [oldPage, ...(path && design ? [path] : [])],
            design: path
              ? { [oldPage]: 'none', ...(design ? { [path]: design } : {}) }
              : design,
          },
        ];
        if (path && !design) {
          registry.push({
            id: 'web.new-design-fixture',
            platform: 'web',
            owner: 'fixture',
            viewports: ['desktop', 'mobile'],
            sources: [path],
          });
        }
        const result = runScreenCertification({
          repoRoot: repo,
          diffBase: base,
          registry,
          workflows: [workflow],
          verifySources: false,
          registrationOnly: true,
          writeDesignBaseline: true,
        });
        const issues = result.receipt.issues.join('\n');
        if (expected) assert.match(issues, expected);
        else assert.equal(result.ok, true, issues);
        if (name === 'retired legacy debt') {
          assert.deepEqual(
            JSON.parse(readFileSync(join(repo, baselinePath), 'utf8')),
            { total: 0, pages: [] }
          );
        }
      } finally {
        rmSync(repo, { recursive: true, force: true });
      }
    });
  }
});
