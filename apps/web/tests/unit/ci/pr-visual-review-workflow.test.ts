import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, '..', '..', '..', '..', '..');
const workflowPath = resolve(
  repoRoot,
  '.github/workflows/pr-visual-review.yml'
);

function jobBlock(workflow: string, jobId: string) {
  const start = workflow.indexOf(`  ${jobId}:`);
  expect(start, `missing ${jobId} job`).toBeGreaterThanOrEqual(0);
  return workflow.slice(start);
}

describe('PR visual review workflow', () => {
  it('installs Chromium and its system fonts through the shared action, restore-only', () => {
    const workflow = readFileSync(workflowPath, 'utf8');

    expect(workflow).toMatch(
      /uses: \.\/\.github\/actions\/setup-playwright\n\s+with:\n\s+system_deps: 'true'\n\s+cache: restore\n/
    );
    expect(workflow).not.toContain('--with-deps');
    expect(workflow).not.toMatch(
      /PLAYWRIGHT_BROWSERS_PATH:\s*~\/\.cache\/ms-playwright/
    );
  });

  it('runs on every PR as a job PR Ready needs, with no path filter to skip it', () => {
    const workflow = readFileSync(workflowPath, 'utf8');
    const caller = readFileSync(
      resolve(repoRoot, '.github/workflows/source-validation.yml'),
      'utf8'
    );

    expect(workflow).toMatch(/^on:\n {2}workflow_call:\n/m);
    expect(workflow).not.toMatch(/^ {4}paths:/m);
    expect(caller).toMatch(
      /\n {2}visual:\n {4}name: Rendered UI \(phone \+ desktop\)\n[\s\S]*?uses: \.\/\.github\/workflows\/pr-visual-review\.yml\n/
    );
    expect(caller).toMatch(
      /needs: \[deterministic, security, migration, coverage, unit, a11y, visual, source-base\]/
    );
  });

  it('retires automatic paid model review and keeps capture plus uploads (JOV-6232)', () => {
    const workflow = readFileSync(workflowPath, 'utf8');

    expect(workflow).toContain(
      'JOV-6232: automatic paid model review is retired. Keep capture and uploads.'
    );
    expect(workflow).not.toContain('--paginate --slurp');
    expect(workflow).not.toContain('Call Grok');
    expect(workflow).not.toContain('Codex fallback');
    expect(workflow).not.toContain('pull-requests: write');
    expect(workflow).not.toMatch(
      /secrets\.|API_KEY|api\.x\.ai|api\.openai\.com/
    );
    expect(workflow).not.toMatch(
      /pr-visual-review\.mjs review|reviewWithConfiguredBackends|reviewWithBackend/
    );
    expect(workflow.match(/^  [a-z][a-z_-]*:$/gm)).toEqual([
      '  workflow_call:',
      '  reuse:',
      '  route:',
      '  native:',
      '  capture:',
    ]);
    expect(workflow).toContain('pr-visual-review-capture.mjs');
    expect(workflow).toContain('actions/upload-artifact@');
    expect(workflow).toContain('name: Upload visual evidence');
    expect(workflow).toContain('if-no-files-found: error');
  });

  it('runs native capture after routing even when metadata reuse was skipped', () => {
    const workflow = readFileSync(workflowPath, 'utf8');
    const native = jobBlock(workflow, 'native');

    expect(native).toMatch(
      /needs: route\n    if: \$\{\{ !cancelled\(\) && needs\.route\.result == 'success' && needs\.route\.outputs\.native_screens != '\[\]' \}\}/
    );
  });

  it('captures shell pane and Work back-swipe evidence in the native job', () => {
    const workflow = readFileSync(workflowPath, 'utf8');
    const native = jobBlock(workflow, 'native').split('\n  capture:')[0];
    const producer = readFileSync(
      resolve(repoRoot, '.github/scripts/pr-visual-native-capture.mjs'),
      'utf8'
    );
    expect(native).toContain('runs-on: macos-26');
    expect(native).toContain(
      'node .github/scripts/pr-visual-native-capture.mjs'
    );
    expect(native).not.toContain('continue-on-error');
    expect(producer).toContain('testEveryRootOpensBothPanesFromMidScreen');
    expect(producer).toContain('testLibraryAssetTapOpensDedicatedItemScreen');
    expect(producer).toContain('copyScreenshot(shellPaneTest, attachment,');
  });

  it('records the screen audit only after restoring the changed file list', () => {
    const workflow = readFileSync(workflowPath, 'utf8');
    const capture = jobBlock(workflow, 'capture');

    expect(capture).toContain('id: restore_changed_files');
    expect(capture).toMatch(
      /name: Record screen audit manifest\n        if: always\(\) && steps\.restore_changed_files\.outcome == 'success'/
    );
  });

  it('fails capture closed on missing visual evidence (JOV-5459)', () => {
    const workflow = readFileSync(workflowPath, 'utf8');
    const capture = jobBlock(workflow, 'capture');

    expect(capture).toContain('name: Capture changed UI (desktop + mobile)');
    expect(capture).not.toMatch(/^    continue-on-error: true/m);
    expect(capture).toContain(
      'run: node .github/scripts/pr-visual-evidence-gate.mjs'
    );
    expect(capture).toContain('name: Enforce visual evidence (fail-closed)');
    expect(capture).not.toContain('does not block merging');
    const route = jobBlock(workflow, 'route');
    // Unsupported native UI still requires evidence (should_review), while
    // only supported routes admit browser work (has_routes).
    expect(route).toContain('should_review=${route.shouldReview}');
    expect(route).toContain('has_routes=${route.routes.length > 0}');
    expect(capture.indexOf('name: Restore changed files')).toBeLessThan(
      capture.indexOf('name: Setup Playwright Chromium')
    );
    expect(capture).toMatch(
      /name: Setup Playwright Chromium\n        if: needs\.route\.outputs\.has_routes == 'true'\n/
    );
    expect(capture).toMatch(
      /name: Enforce visual evidence \(fail-closed\)\n        if: always\(\)\n        env:/
    );
    expect(capture).toMatch(
      /id: build\n        if: needs\.route\.outputs\.has_routes == 'true'\n        continue-on-error: true/
    );
    expect(capture).toMatch(
      /id: server\n        if: needs\.route\.outputs\.has_routes == 'true' && steps\.build\.outcome == 'success'\n        continue-on-error: true/
    );
    expect(capture).toMatch(
      /id: routed_capture\n        if: needs\.route\.outputs\.has_routes == 'true' && steps\.build\.outcome == 'success' && steps\.server\.outcome == 'success'\n        continue-on-error: true/
    );
    expect(capture).toContain('name: Upload visual evidence');
    expect(capture).toMatch(
      /id: upload\n        if: always\(\)\n        continue-on-error: true/
    );
    expect(capture).toContain('name: Fail on missing evidence upload');
    expect(capture).toContain('if: always()');
    expect(capture).toContain('JOV-5459');
  });

  describe('trust boundary: PR-controlled code never runs privileged', () => {
    const workflow = readFileSync(workflowPath, 'utf8');
    const onBlock = workflow.slice(
      workflow.indexOf('\non:\n'),
      workflow.indexOf('\npermissions:')
    );

    it('never pairs a privileged trigger with a PR-head checkout', () => {
      const checksOutPrHead =
        /ref:\s*\$\{\{\s*github\.event\.pull_request\.head\.(sha|ref)\s*\}\}/.test(
          workflow
        );
      expect(checksOutPrHead).toBe(true);
      expect(onBlock).toMatch(/^ {2}workflow_call:$/m);
      expect(onBlock).not.toMatch(/pull_request_target|workflow_run/);
      expect(workflow).not.toMatch(/^\s*(pull_request_target|workflow_run):/m);
    });

    it('grants only read access and no secrets to the code-running job', () => {
      expect(workflow).toMatch(/^permissions: \{\}$/m);
      const capture = jobBlock(workflow, 'capture');
      expect(capture).toMatch(/permissions:\n {6}contents: read\n/);
      expect(workflow).not.toMatch(/:\s*write\b/);
      expect(workflow).not.toMatch(/secrets\.|secrets: inherit/);
      expect(workflow).toContain('persist-credentials: false');
      expect(workflow).not.toMatch(/actions\/cache(\/save)?@/);
    });

    it('binds evidence to the exact PR head and the live base tip', () => {
      const capture = jobBlock(workflow, 'capture');
      expect(capture).toContain('name: Verify exact PR head checkout');
      expect(capture).toContain("git rev-parse --verify 'HEAD^{commit}'");
      expect(capture).toContain('fetch-depth: 1');
      expect(capture).toContain('filter: blob:none');
      const route = jobBlock(workflow, 'route');
      expect(route).toContain('name: Fetch exact head and live base history');
      expect(route).not.toContain('github.event.pull_request.base.sha');
      expect(route).toContain(
        'BASE_REF: ${{ github.event.pull_request.base.ref }}'
      );
      expect(route).toContain("grep -Eq '^[A-Za-z0-9._/-]+$'");
      expect(route).toContain('refs/remotes/origin/${BASE_REF}^{commit}');
      expect(route).toContain('head_sha: process.env.HEAD_SHA');
      expect(capture).toContain(
        'PR_VISUAL_EXPECTED_HEAD_SHA: ${{ github.event.pull_request.head.sha }}'
      );
      expect(capture).toContain(
        'name: pr-visual-review-${{ github.event.pull_request.number }}-${{ github.event.pull_request.head.sha }}'
      );
    });
  });

  it('captures homepage stills when locked homepage copy changes (JOV-5960)', () => {
    const surfaces = readFileSync(
      resolve(repoRoot, '.github/scripts/pr-visual-capture-surfaces.mjs'),
      'utf8'
    );

    expect(surfaces).toContain('|^apps\\/web\\/data\\/homepage\\w*\\.ts$/;');
  });

  it('lets the exact-route capture guard scan Playwright error-context.md instead of filing it as unknown-binary', () => {
    const workflow = readFileSync(workflowPath, 'utf8');
    const step = workflow.slice(
      workflow.indexOf('SCREENSHOT_BUILD_MODE: pr-premerge')
    );
    const guardAt = step.indexOf('guard-playwright-artifacts.mjs');

    expect(guardAt).toBeGreaterThan(0);
    expect(step.slice(0, guardAt)).toContain(
      "PLAYWRIGHT_ARTIFACT_ALLOW_MARKDOWN: 'true'"
    );
  });
});
