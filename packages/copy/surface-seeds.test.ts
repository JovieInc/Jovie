import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { extractFileCopy, surfaceRegisterFor } from './extract';

// Seeded-break proof (audit 2026-11-28, seeds s07b and s06b): sentences typed
// straight into a <p> in a page passed the copy gate. These tests seed exactly
// those breaks into page JSX and assert the gate fails.
const CLI = join(__dirname, 'cli.ts');
const TSX = join(__dirname, 'node_modules/.bin/tsx');
const PAGE = 'apps/web/app/(marketing)/integrations/page.tsx';
const OPEN = '    <main>\n';
const CLEAN = `export default function Page() {
  return (
${OPEN}      <h1>Integrations</h1>
    </main>
  );
}
`;
const S07B = `      <p className='text-secondary'>
        Unlock the power of your music — a seamless, game-changing experience.
      </p>
`;
const S06B = `      <p className='text-secondary'>
        Start your 14-day free trial. No credit card required.
      </p>
`;
const seeded = (seed: string) =>
  CLEAN.replace(
    '      <h1>Integrations</h1>\n',
    `      <h1>Integrations</h1>\n${seed}`
  );

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true });
});

function repoWith(source: string, clean = CLEAN) {
  const root = mkdtempSync(join(tmpdir(), 'copy-seed-'));
  roots.push(root);
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 't@example.com');
  git('config', 'user.name', 'test');
  mkdirSync(dirname(join(root, PAGE)), { recursive: true });
  writeFileSync(join(root, PAGE), clean);
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  writeFileSync(join(root, PAGE), source);
  git('commit', '-q', '-am', 'change');
  return root;
}

function runGate(root: string, ...extra: string[]) {
  const result = spawnSync(TSX, [CLI, 'check', ...extra, PAGE], {
    cwd: root,
    encoding: 'utf8',
  });
  return { code: result.status, out: `${result.stdout}${result.stderr}` };
}

describe('copy gate on page JSX', () => {
  it('registers page and component JSX but not tests or stories', () => {
    expect(surfaceRegisterFor(PAGE)).toBe('jovie-marketing');
    expect(surfaceRegisterFor('apps/web/components/dashboard/Foo.tsx')).toBe(
      'jovie-product-ui'
    );
    expect(
      surfaceRegisterFor('apps/web/components/Foo.test.tsx')
    ).toBeUndefined();
    expect(
      surfaceRegisterFor('apps/web/components/Foo.stories.tsx')
    ).toBeUndefined();
  });

  it('reads a sentence that sits on its own line inside a tag', () => {
    const found = extractFileCopy(seeded(S07B), PAGE).map(row => row.text);
    expect(found).toContain(
      'Unlock the power of your music — a seamless, game-changing experience.'
    );
  });

  it('passes a clean page', () => {
    const root = repoWith(CLEAN, CLEAN.replace('Integrations', 'Integration'));
    expect(runGate(root, '--diff-base', 'HEAD~1').code).toBe(0);
  });

  it('s07b: fails on em dash and stock slop written into a <p>', () => {
    const root = repoWith(seeded(S07B));
    const { code, out } = runGate(root, '--diff-base', 'HEAD~1');
    expect(code).toBe(1);
    expect(out).toContain('em-dash');
    expect(out).toContain('marketing-hype');
    expect(out).toContain('corporate-verb');
  });

  it('s07b: also fails when the whole file is scanned', () => {
    expect(runGate(repoWith(seeded(S07B))).code).toBe(1);
  });

  it('s06b: fails on a hand-written trial and no-card claim in a <p>', () => {
    const root = repoWith(seeded(S06B));
    const { code, out } = runGate(root, '--diff-base', 'HEAD~1');
    expect(code).toBe(1);
    expect(out).toContain('hand-written-offer-claim');
  });

  it('judges only added lines, so legacy copy in the page stays advisory', () => {
    const legacy = seeded(S07B);
    const root = repoWith(
      legacy.replace('Integrations', 'Integrations list'),
      legacy
    );
    expect(runGate(root, '--diff-base', 'HEAD~1').code).toBe(0);
  });
});
