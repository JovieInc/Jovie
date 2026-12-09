import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { load } from 'js-yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { type ActionStep, evaluateCondition } from './runner-setup-fixture';

const repoRoot = resolve(import.meta.dirname, '../../../../..');
const workflow = load(
  readFileSync(join(repoRoot, '.github/workflows/pr-visual-review.yml'), 'utf8')
) as { jobs: Record<'route' | 'capture', { steps: ActionStep[] }> };
const steps = workflow.jobs.capture.steps;
const step = (name: string) => {
  const found = [...workflow.jobs.route.steps, ...steps].find(
    candidate => candidate.name === name
  );
  if (!found) throw new Error(`Missing visual step: ${name}`);
  return found;
};
const temporaryRoots: string[] = [];
const fixtureEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: 'CI Fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.test',
  GIT_COMMITTER_NAME: 'CI Fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.test',
  GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
  GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
};
const uiPath = 'apps/web/components/homepage/Hero.tsx';

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, {
    cwd,
    env: fixtureEnv,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function write(root: string, path: string, content: string) {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function fixture(
  change: 'docs' | 'ui' | 'rename' | 'native' | 'photos' = 'ui'
) {
  const root = mkdtempSync(join(tmpdir(), 'jovie-visual-routing-'));
  temporaryRoots.push(root);
  const remote = join(root, 'remote.git');
  const source = join(root, 'source');
  const checkout = join(root, 'checkout');
  const temp = join(root, 'runner-temp');
  for (const path of [source, temp]) mkdirSync(path);
  git(root, 'init', '--bare', remote);
  git(remote, 'config', 'uploadpack.allowFilter', 'true');
  git(source, 'init', '--initial-branch=main');
  git(source, 'remote', 'add', 'origin', remote);
  mkdirSync(join(source, '.github/scripts'), { recursive: true });
  for (const file of readdirSync(join(repoRoot, '.github/scripts'))) {
    if (file.startsWith('pr-visual') && file.endsWith('.mjs')) {
      copyFileSync(
        join(repoRoot, '.github/scripts', file),
        join(source, '.github/scripts', file)
      );
    }
  }
  write(source, uiPath, 'export const Hero = "original";\n');
  git(source, 'add', '.');
  git(source, 'commit', '-m', 'base fixture');
  const ancestor = git(source, 'rev-parse', 'HEAD');
  git(source, 'checkout', '-b', 'feature');
  if (change === 'rename') {
    mkdirSync(join(source, 'docs'), { recursive: true });
    renameSync(join(source, uiPath), join(source, 'docs/retired-hero.txt'));
  } else if (change === 'photos') {
    write(
      source,
      'apps/ios/Jovie/Features/Photos/PhotoSwipeView.swift',
      'struct PhotoSwipeView {}\n'
    );
  } else if (change === 'native') {
    write(source, 'apps/ios/Jovie/NewScreen.swift', 'struct NewScreen {}\n');
  } else {
    write(
      source,
      change === 'docs' ? 'docs/notes.md' : uiPath,
      'updated fixture\n'
    );
  }
  git(source, 'add', '.');
  git(source, 'commit', '-m', 'source change');
  const head = git(source, 'rev-parse', 'HEAD');
  git(source, 'checkout', 'main');
  write(source, 'docs/base-only.md', 'base advanced\n');
  git(source, 'add', '.');
  git(source, 'commit', '-m', 'advance base');
  const base = git(source, 'rev-parse', 'HEAD');
  git(source, 'branch', 'unrelated');
  git(source, 'tag', 'unrelated-tag');
  git(source, 'push', 'origin', 'main', 'feature', 'unrelated', '--tags');
  git(
    root,
    'clone',
    '--depth=1',
    '--filter=blob:none',
    '--single-branch',
    '--no-tags',
    '--branch=feature',
    pathToFileURL(remote).href,
    checkout
  );
  return {
    root,
    checkout,
    ancestor,
    base,
    head,
    env: {
      ...fixtureEnv,
      BASE_REF: 'main',
      HEAD_SHA: head,
      RUNNER_TEMP: temp,
      GITHUB_OUTPUT: join(temp, 'output'),
      PR_VISUAL_OUT: 'pr-visual-artifacts',
    },
  };
}

function run(
  setup: ReturnType<typeof fixture>,
  name: string,
  env: Record<string, string> = {}
) {
  return spawnSync('bash', ['-euo', 'pipefail', '-c', step(name).run ?? ''], {
    cwd: setup.checkout,
    env: { ...setup.env, ...env },
    encoding: 'utf8',
  });
}

function route(setup: ReturnType<typeof fixture>) {
  const verified = run(setup, 'Verify exact PR head checkout');
  expect(verified.status, verified.stderr).toBe(0);
  const fetched = run(setup, 'Fetch exact head and live base history');
  expect(fetched.status, fetched.stderr).toBe(0);
  const routed = run(setup, 'Route changed files');
  expect(routed.status, routed.stderr).toBe(0);
  return JSON.parse(
    readFileSync(
      join(setup.checkout, 'pr-visual-artifacts/routing.json'),
      'utf8'
    )
  );
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

describe('visual routing before dependency setup', () => {
  it('uses the pinned Node runtime for dependency-free routing and the existing read-only compiler cache', () => {
    const runtime = step('Setup visual routing runtime');
    expect(runtime.uses).toMatch(/^actions\/setup-node@[0-9a-f]{40}$/);
    expect(runtime.with?.['node-version-file']).toBe('.nvmrc');
    expect(steps.indexOf(runtime)).toBeLessThan(
      steps.indexOf(step('Restore changed files'))
    );
    const source = load(
      readFileSync(
        join(repoRoot, '.github/workflows/source-validation.yml'),
        'utf8'
      )
    ) as { jobs: { coverage: { steps: ActionStep[] } } };
    const sourceRestore = source.jobs.coverage.steps.find(
      candidate => candidate.name === 'Restore Next build cache (read-only)'
    );
    const restore = step('Restore Next build cache (read-only)');
    expect(sourceRestore).toBeDefined();
    expect(restore.with).toEqual(sourceRestore?.with);
    expect(restore.uses).toBe(sourceRestore?.uses);
    expect(restore.uses).toMatch(/^actions\/cache\/restore@[0-9a-f]{40}$/);
    expect(
      steps.some(candidate =>
        /actions\/cache(?:\/save)?@/.test(candidate.uses ?? '')
      )
    ).toBe(false);
    const build = step('Build web app for deterministic capture');
    expect(build.run).toBe('pnpm turbo build --filter=@jovie/web');
    expect(build.env?.TURBO_ENGINE_READ_ONLY).toBe('1');
    expect(build.env?.TURBO_CACHE).toBe('local:r');
    expect(steps.indexOf(restore)).toBeLessThan(steps.indexOf(build));
    for (const cacheHit of ['true', 'false', '']) {
      expect(
        evaluateCondition(build.if, {
          'needs.route.outputs.has_routes': 'true',
          'steps.next-build-cache.outputs.cache-hit': cacheHit,
        })
      ).toBe(true);
    }
  });

  it('recovers complete head/base ancestry without fetching unrelated refs or changing the head', () => {
    const setup = fixture();
    expect(git(setup.checkout, 'rev-parse', '--is-shallow-repository')).toBe(
      'true'
    );
    const result = route(setup);
    expect(git(setup.checkout, 'rev-parse', '--is-shallow-repository')).toBe(
      'false'
    );
    expect(git(setup.checkout, 'rev-parse', 'HEAD')).toBe(setup.head);
    expect(git(setup.checkout, 'merge-base', 'HEAD', 'origin/main')).toBe(
      setup.ancestor
    );
    expect(
      git(setup.checkout, 'for-each-ref', '--format=%(refname)')
    ).not.toMatch(/unrelated/);
    expect(result).toMatchObject({
      base_sha: setup.base,
      head_sha: setup.head,
      merge_base_available: true,
      shouldReview: true,
      files: [uiPath],
    });
    expect(result.routes).toContain('/');
    // Reused workspaces may already contain complete history.
    expect(run(setup, 'Fetch exact head and live base history').status).toBe(0);
  });

  it('keeps a removed UI path when an unchanged file is renamed outside UI', () => {
    const result = route(fixture('rename'));
    expect(result.files).toEqual([uiPath, 'docs/retired-hero.txt']);
    expect(result.shouldReview).toBe(true);
    expect(result.routes).toContain('/');
  });

  it.each(['docs', 'ui'] as const)(
    'routes %s without node_modules and admits dependency/build/capture work only for routed UI',
    change => {
      const setup = fixture(change);
      const result = route(setup);
      expect(existsSync(join(setup.checkout, 'node_modules'))).toBe(false);
      const hasRoutes = change === 'ui';
      expect(result.routes.length > 0).toBe(hasRoutes);
      const context = {
        'needs.route.outputs.has_routes': String(hasRoutes),
        'steps.build.outcome': 'success',
        'steps.server.outcome': 'success',
      };
      for (const name of [
        'Setup capture dependencies',
        'Setup Playwright Chromium',
        'Restore Next build cache (read-only)',
        'Build web app for deterministic capture',
        'Start production server',
        'Capture routed surfaces',
        'Certify marketing route DOM invariants',
        'Capture exact marketing routes (marketing-routes.spec.ts)',
      ]) {
        expect(evaluateCondition(step(name).if, context), name).toBe(hasRoutes);
      }
      expect(steps.indexOf(step('Restore changed files'))).toBeLessThan(
        steps.indexOf(step('Setup capture dependencies'))
      );
      const gate = run(setup, 'Enforce visual evidence (fail-closed)', {
        PR_VISUAL_EXPECTED_HEAD_SHA: setup.head,
        BUILD_OUTCOME: 'skipped',
        SERVER_OUTCOME: 'skipped',
        CAPTURE_OUTCOME: 'skipped',
      });
      expect(gate.status).toBe(hasRoutes ? 1 : 0);
    }
  );

  it('keeps unsupported native UI red even when no browser route can be installed', () => {
    const setup = fixture('native');
    const result = route(setup);
    expect(result.shouldReview).toBe(true);
    expect(result.routes).toEqual([]);
    const gate = run(setup, 'Enforce visual evidence (fail-closed)', {
      PR_VISUAL_EXPECTED_HEAD_SHA: setup.head,
    });
    expect(gate.status).toBe(1);
  });

  it('classifies capability contract, compiler, and report files as non-rendering', async () => {
    const router = join(
      repoRoot,
      '.github/scripts/pr-visual-capture-surfaces.mjs'
    );
    const { routeChangedFiles } = await import(pathToFileURL(router).href);
    const distributionPaths = [
      'apps/web/lib/agent-acquisition/api.ts',
      'apps/web/lib/agent-acquisition/draft-tool-descriptors.ts',
      'apps/web/lib/agent-distribution/capability-candidate.ts',
      'apps/web/lib/agent-distribution/capability-compatibility.ts',
      'apps/web/lib/agent-distribution/capability-contract.ts',
      'apps/web/lib/agent-distribution/distribution-io.ts',
      'apps/web/lib/agent-distribution/generated/capability-compatibility.json',
    ];
    expect(routeChangedFiles(distributionPaths)).toMatchObject({
      shouldReview: false,
      routes: [],
      reason: 'no-ui-change',
    });
    expect(routeChangedFiles([...distributionPaths, uiPath])).toMatchObject({
      shouldReview: true,
      routes: ['/'],
    });
    const unclassified =
      'apps/web/lib/agent-distribution/distribution-panel.tsx';
    expect(
      routeChangedFiles([...distributionPaths, unclassified])
    ).toMatchObject({
      shouldReview: true,
      routes: [],
      review_status: 'unavailable',
      missingCoverage: [{ file: unclassified, reason: 'unsupported-surface' }],
    });
  });

  it('requires a matching dark iPhone screenshot at the routed head', () => {
    const setup = fixture('photos');
    const result = route(setup);
    expect(result.routes).toEqual([]);
    expect(result.nativeScreens).toEqual(['ios-library-photos']);
    const gate = () =>
      run(setup, 'Enforce visual evidence (fail-closed)', {
        PR_VISUAL_EXPECTED_HEAD_SHA: setup.head,
      });
    expect(gate().status).toBe(1);
    const manifest = (sourceSha: string, screen: string, appearance = 'dark') =>
      write(
        setup.checkout,
        'pr-visual-artifacts/ios/manifest.json',
        JSON.stringify({
          sourceSha,
          nativeCaptures: [
            {
              screen,
              device: 'iPhone 17',
              appearance,
              screenshot: 'ios-library-photos.png',
            },
          ],
        })
      );
    manifest(setup.head, 'ios-library-photos');
    expect(gate().status).toBe(1);
    writeFileSync(
      join(setup.checkout, 'pr-visual-artifacts/ios/ios-library-photos.png'),
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aVX0AAAAASUVORK5CYII=',
        'base64'
      )
    );
    manifest(setup.ancestor, 'ios-library-photos');
    expect(gate().status).toBe(1);
    manifest(setup.head, 'ios-shell');
    expect(gate().status).toBe(1);
    manifest(setup.head, 'ios-library-photos', 'light');
    expect(gate().status).toBe(1);
    manifest(setup.head, 'ios-library-photos');
    const passed = gate();
    expect(passed.status, passed.stderr).toBe(0);
    expect(
      JSON.parse(
        readFileSync(
          join(setup.checkout, 'pr-visual-artifacts/manifest.json'),
          'utf8'
        )
      )
    ).toMatchObject({
      sourceSha: setup.head,
      nativeCaptures: [
        {
          screen: 'ios-library-photos',
          screenshot: 'ios/ios-library-photos.png',
        },
      ],
    });
  });

  it('rejects wrong source heads and invalid base refs before fetching', () => {
    const setup = fixture();
    const wrongHead = run(setup, 'Fetch exact head and live base history', {
      HEAD_SHA: setup.ancestor,
    });
    expect(wrongHead.status).not.toBe(0);
    const unsafeBase = run(setup, 'Fetch exact head and live base history', {
      BASE_REF: '../main',
    });
    expect(unsafeBase.status).not.toBe(0);
    expect(git(setup.checkout, 'rev-parse', 'HEAD')).toBe(setup.head);
  });
});
