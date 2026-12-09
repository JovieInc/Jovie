import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { evaluateVisualEvidence } from '../../../.github/scripts/pr-visual-evidence-gate.mjs';

test('The protected frame endpoint requires Mac Home and Inbox visual proof', () => {
  const routing = routeChangedFiles([
    'apps/web/app/api/mobile/v1/approvals/[id]/evidence/route.ts',
  ]);
  assert.deepEqual(routing.routes, []);
  assert.deepEqual(routing.nativeScreens, [
    'mac-approval-home',
    'mac-approval-inbox',
  ]);
  assert.equal(routing.missingCoverage, undefined);
});

test('Mac Home and Inbox need separate dark Mac screenshots at the exact head', () => {
  const artifacts = mkdtempSync(join(tmpdir(), 'mac-visual-routing-'));
  const head = 'c'.repeat(40);
  const routing = routeChangedFiles([
    'apps/ios/JovieMac/MacApprovalPreview.swift',
  ]);
  assert.deepEqual(routing.routes, []);
  const screens = ['mac-approval-home', 'mac-approval-inbox'];
  assert.deepEqual(routing.nativeScreens, screens);
  const directory = join(artifacts, 'ios');
  try {
    mkdirSync(directory);
    writeFileSync(
      join(artifacts, 'routing.json'),
      JSON.stringify({ ...routing, head_sha: head })
    );
    const image = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aVX0AAAAASUVORK5CYII=',
      'base64'
    );
    const capture = (screen, device = 'Mac') => ({
      screen,
      device,
      appearance: 'dark',
      screenshot: `${screen}.png`,
    });
    const manifest = (sourceSha, nativeCaptures) =>
      writeFileSync(
        join(directory, 'manifest.json'),
        JSON.stringify({ sourceSha, nativeCaptures })
      );
    const verify = () =>
      evaluateVisualEvidence({
        artifactDir: artifacts,
        stages: {},
        expectedHeadSha: head,
      });
    manifest(head, [capture(screens[0])]);
    writeFileSync(join(directory, `${screens[0]}.png`), image);
    assert.deepEqual(verify().missingEvidence, [
      'ios/manifest.json#mac-approval-inbox',
    ]);

    writeFileSync(join(directory, `${screens[1]}.png`), image);
    manifest(head, [capture(screens[0]), capture(screens[1], 'iPhone 17')]);
    assert.equal(verify().ok, false);
    manifest(
      'a'.repeat(40),
      screens.map(screen => capture(screen))
    );
    assert.deepEqual(verify().missingEvidence, ['ios/manifest.json#sourceSha']);
    manifest(
      head,
      screens.map(screen => capture(screen))
    );
    assert.equal(verify().ok, true);
  } finally {
    rmSync(artifacts, { recursive: true, force: true });
  }
});
