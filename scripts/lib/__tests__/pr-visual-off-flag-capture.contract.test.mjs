import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { NON_RENDERING_FILES } from '../../../.github/scripts/pr-visual-non-rendering-files.mjs';
import {
  CODE_FLAGS_PATH,
  offFlagCaptureVerdict,
  readOffFlagSides,
} from '../../../.github/scripts/pr-visual-off-flag-capture.mjs';
import { LIMIT, lineCount } from '../../company-guards/size.mjs';
import { CODE_FLAGS_PATH as LEDGER_CODE_FLAGS_PATH } from '../release-flags.mjs';

const REPO = join(import.meta.dirname, '../../..');
const fixture = name =>
  readFileSync(join(import.meta.dirname, 'fixtures/jov-17901', name), 'utf8');
const base = fixture('code-flags-29389-base.ts');
const head29389 = fixture('code-flags-29389-head.ts');
const ANCHOR = '  IN_HOUSE_RESOLVER: false,\n';
const insert = extra => base.replace(ANCHOR, `${ANCHOR}${extra}`);
const sides = (headText, extra = {}) => ({
  baseText: base,
  headText,
  mergeBaseReadable: true,
  ...extra,
});

const ADDED_29389 = `  // JOV-17677 release flag: kit library and artboard in Work (the /api/kits
  // routes and /app/library?kit=). Default off for creators; staff (admins)
  // see it first. FEATURE_KIT_LIBRARY=true opens it to every creator.
  KIT_LIBRARY: false,
`;

const PR_29389_FILES = [
  'apps/web/app/api/kits/artboard/route.test.ts',
  'apps/web/app/api/kits/artboard/route.ts',
  'apps/web/app/api/kits/elements/purpose/route.test.ts',
  'apps/web/app/api/kits/elements/purpose/route.ts',
  'apps/web/app/api/kits/elements/route.test.ts',
  'apps/web/app/api/kits/elements/route.ts',
  'apps/web/app/api/kits/make-canon/route.test.ts',
  'apps/web/app/api/kits/make-canon/route.ts',
  'apps/web/app/api/kits/route.test.ts',
  'apps/web/app/api/kits/route.ts',
  'apps/web/data/product-truth/registry.ts',
  CODE_FLAGS_PATH,
  'apps/web/lib/kits/kit-artboard.server.ts',
  'apps/web/lib/kits/kit-elements.server.ts',
  'apps/web/lib/kits/kit-flag.ts',
  'apps/web/lib/kits/kit-library.server.test.ts',
  'apps/web/lib/kits/kit-library.server.ts',
  'apps/web/lib/kits/kit-route-access.test.ts',
  'apps/web/lib/kits/kit-route-access.ts',
  'apps/web/tests/node-environment-files.json',
  'canon/release-flags.json',
];

const STILL_CAPTURED = [
  'apps/web/app/api/kits/artboard/route.ts',
  'apps/web/app/api/kits/elements/purpose/route.ts',
  'apps/web/app/api/kits/elements/route.ts',
  'apps/web/app/api/kits/make-canon/route.ts',
  'apps/web/app/api/kits/route.ts',
  'apps/web/lib/kits/kit-artboard.server.ts',
  'apps/web/lib/kits/kit-elements.server.ts',
  'apps/web/lib/kits/kit-flag.ts',
  'apps/web/lib/kits/kit-route-access.ts',
];

function asksForCapture(headText, extra) {
  const routed = routeChangedFiles([CODE_FLAGS_PATH], {
    offFlagSides: sides(headText, extra),
  });
  expect(routed.missingCoverage).toEqual([
    { file: CODE_FLAGS_PATH, reason: 'unsupported-surface' },
  ]);
  expect(offFlagCaptureVerdict(sides(headText, extra)).exempt).toBe(false);
}

describe('new off code flags', () => {
  it('treats the real jovie#29389 change as comments plus KIT_LIBRARY: false', () => {
    expect(head29389).toBe(base.replace(ANCHOR, `${ANCHOR}${ADDED_29389}`));
    expect(offFlagCaptureVerdict(sides(head29389))).toEqual({
      exempt: true,
      reason: 'new-off-flags',
      added: ['KIT_LIBRARY'],
    });
    expect(
      routeChangedFiles([CODE_FLAGS_PATH], { offFlagSides: sides(head29389) })
    ).toEqual({
      shouldReview: false,
      routes: [],
      reason: 'no-ui-change',
      review_status: 'skipped',
    });
  });

  it('exempts one new literal-false key and the comment that comes with it', () => {
    const head = insert('  // ships off\n  ALPHA_OFF: false,\n');
    expect(offFlagCaptureVerdict(sides(head))).toEqual({
      exempt: true,
      reason: 'new-off-flags',
      added: ['ALPHA_OFF'],
    });
    expect(
      routeChangedFiles([CODE_FLAGS_PATH], { offFlagSides: sides(head) })
        .shouldReview
    ).toBe(false);
  });

  it('exempts two new literal-false keys', () => {
    const head = insert(
      '  // a\n  ALPHA_OFF: false,\n  // b\n  BETA_OFF: false,\n'
    );
    expect(offFlagCaptureVerdict(sides(head)).added).toEqual([
      'ALPHA_OFF',
      'BETA_OFF',
    ]);
    expect(
      routeChangedFiles([CODE_FLAGS_PATH], { offFlagSides: sides(head) })
        .shouldReview
    ).toBe(false);
  });

  it('still captures a component edited beside an off flag', () => {
    const head = insert('  // ships off\n  ALPHA_OFF: false,\n');
    const routed = routeChangedFiles(
      [CODE_FLAGS_PATH, 'packages/ui/src/button.tsx'],
      { offFlagSides: sides(head) }
    );
    expect(routed).toEqual({
      shouldReview: true,
      routes: ['/'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
    expect(JSON.stringify(routed)).not.toContain(CODE_FLAGS_PATH);
  });

  it('drops only code-flags.ts from the jovie#29389 file list', () => {
    const routed = routeChangedFiles(PR_29389_FILES, {
      root: REPO,
      offFlagSides: sides(head29389),
    });
    expect(routed.missingCoverage.map(item => item.file)).toEqual(
      STILL_CAPTURED
    );
    expect(routed.shouldReview).toBe(true);
    expect(routed.review_status).toBe('unavailable');
  });
});

describe('must still capture', () => {
  it('captures an existing flag whose value changed', () => {
    const head = base.replace(
      'IN_HOUSE_RESOLVER: false',
      'IN_HOUSE_RESOLVER: true'
    );
    asksForCapture(head);
    expect(offFlagCaptureVerdict(sides(head)).reason).toBe('value-changed');
  });

  it('captures a removed or renamed flag', () => {
    asksForCapture(base.replace(`  IN_HOUSE_RESOLVER: false,\n`, ''));
    expect(
      offFlagCaptureVerdict(
        sides(base.replace(ANCHOR, '  IN_HOUSE_RESOLVER_NEXT: false,\n'))
      ).reason
    ).toBe('removed-or-renamed');
    asksForCapture(base.replace(ANCHOR, '  IN_HOUSE_RESOLVER_NEXT: false,\n'));
  });

  it('captures a new flag set to true', () => {
    const head = insert('  ALPHA_ON: true,\n');
    asksForCapture(head);
    expect(offFlagCaptureVerdict(sides(head)).reason).toBe(
      'new-flag-not-false'
    );
  });

  it.each(['  ALPHA_ON: !false,\n', '  ALPHA_ON: false as boolean,\n'])(
    'captures a new flag that is not the literal false: %s',
    line => {
      const head = insert(line);
      asksForCapture(head);
      expect(offFlagCaptureVerdict(sides(head)).reason).toBe('unparseable');
    }
  );

  it('captures one good new flag plus any other change', () => {
    const head = insert('  ALPHA_OFF: false,\n').replace(
      'return CODE_FLAGS[name];',
      'return CODE_FLAGS[name]; // touched'
    );
    asksForCapture(head);
    expect(offFlagCaptureVerdict(sides(head)).reason).toBe('outside-object');
  });

  it('captures a change outside the CODE_FLAGS object', () => {
    const head = base.replace(
      'export function isCodeFlagEnabled',
      'export function isCodeFlagEnabled /* touched */'
    );
    asksForCapture(head);
    expect(offFlagCaptureVerdict(sides(head)).reason).toBe('outside-object');
  });

  it('captures a duplicate key, a spread, or a computed key', () => {
    const duplicate = insert('  IN_HOUSE_RESOLVER: false,\n');
    const spread = insert('  ...OTHER_FLAGS,\n');
    const computed = insert('  [key]: false,\n');
    expect(offFlagCaptureVerdict(sides(duplicate)).reason).toBe(
      'duplicate-key'
    );
    expect(offFlagCaptureVerdict(sides(spread)).reason).toBe('spread');
    expect(offFlagCaptureVerdict(sides(computed)).reason).toBe('computed-key');
    asksForCapture(duplicate);
    asksForCapture(spread);
    asksForCapture(computed);
  });

  it('captures a missing or unparseable file on either side', () => {
    expect(
      offFlagCaptureVerdict({
        baseText: null,
        headText: head29389,
        mergeBaseReadable: true,
      }).reason
    ).toBe('unreadable');
    expect(
      offFlagCaptureVerdict({
        baseText: base,
        headText: '',
        mergeBaseReadable: true,
      }).reason
    ).toBe('unreadable');
    expect(
      offFlagCaptureVerdict(sides('export const CODE_FLAGS = not-an-object;'))
        .reason
    ).toBe('unparseable');
    asksForCapture('export const CODE_FLAGS = not-an-object;');
  });

  it('captures when the merge base is not readable', () => {
    const verdict = offFlagCaptureVerdict(
      sides(head29389, { mergeBaseReadable: false })
    );
    expect(verdict).toEqual({ exempt: false, reason: 'no-merge-base' });
    asksForCapture(head29389, { mergeBaseReadable: false });
  });

  it('captures a comment-only edit and a reorder of existing keys', () => {
    expect(offFlagCaptureVerdict(sides(insert('  // note\n'))).reason).toBe(
      'no-new-off-flag'
    );
    const reordered = base
      .replace('  CHATGPT_APP_DIRECTORY_MCP: false,\n', '')
      .replace(
        ANCHOR,
        `${ANCHOR}  CHATGPT_APP_DIRECTORY_MCP: false,\n  ALPHA_OFF: false,\n`
      );
    asksForCapture(reordered);
    expect(offFlagCaptureVerdict(sides(reordered)).reason).toBe('reordered');
  });

  it('does not exempt the file when no comparison is available', () => {
    expect(routeChangedFiles([CODE_FLAGS_PATH]).missingCoverage).toEqual([
      { file: CODE_FLAGS_PATH, reason: 'unsupported-surface' },
    ]);
  });
});

describe('guardrails', () => {
  it('does not list code-flags.ts as non-rendering', () => {
    expect(NON_RENDERING_FILES.has(CODE_FLAGS_PATH)).toBe(false);
    expect(CODE_FLAGS_PATH).toBe(LEDGER_CODE_FLAGS_PATH);
  });

  it('keeps the router at the 500-line limit', () => {
    const router = readFileSync(
      join(REPO, '.github/scripts/pr-visual-capture-surfaces.mjs'),
      'utf8'
    );
    expect(lineCount(router)).toBeLessThanOrEqual(LIMIT);
    expect(router).toContain('exemptOffFlagFile');
  });

  it('loads the sibling from the full route checkout', () => {
    const workflow = readFileSync(
      join(REPO, '.github/workflows/pr-visual-review.yml'),
      'utf8'
    );
    const route = workflow.split(/^  route:/m)[1].split(/^  native:/m)[0];
    expect(route).toContain('pr-visual-capture-surfaces.mjs');
    expect(route).not.toContain('sparse-checkout');
  });

  it('refuses an unsafe base sha before git runs', () => {
    let called = false;
    const result = readOffFlagSides(
      REPO,
      { MERGE_BASE_AVAILABLE: 'true', BASE_SHA: '$(touch pwned)' },
      {
        exec() {
          called = true;
          return '';
        },
      }
    );
    expect(result).toEqual({ mergeBaseReadable: false });
    expect(called).toBe(false);
  });

  it('reads the merge-base file and fails closed when git cannot', () => {
    const dir = mkdtempSync(join(tmpdir(), 'off-flag-'));
    const file = join(dir, CODE_FLAGS_PATH);
    const git = args =>
      execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
    try {
      git(['init', '-b', 'main']);
      mkdirSync(join(dir, 'apps/web/lib/flags'), { recursive: true });
      writeFileSync(file, base);
      git(['config', 'user.email', 'off-flag@example.com']);
      git(['config', 'user.name', 'off-flag']);
      git(['config', 'commit.gpgsign', 'false']);
      git(['add', '.']);
      git(['commit', '-m', 'base']);
      const baseSha = git(['rev-parse', 'HEAD']).trim();
      writeFileSync(file, head29389);
      git(['add', '.']);
      git(['commit', '-m', 'head']);
      expect(
        readOffFlagSides(dir, {
          MERGE_BASE_AVAILABLE: 'true',
          BASE_SHA: baseSha,
        })
      ).toEqual({
        baseText: base,
        headText: head29389,
        mergeBaseReadable: true,
      });
      expect(
        readOffFlagSides(dir, {
          MERGE_BASE_AVAILABLE: 'false',
          BASE_SHA: baseSha,
        })
      ).toEqual({ mergeBaseReadable: false });
      rmSync(file);
      expect(
        readOffFlagSides(dir, {
          MERGE_BASE_AVAILABLE: 'true',
          BASE_SHA: baseSha,
        })
      ).toEqual({ mergeBaseReadable: false });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
