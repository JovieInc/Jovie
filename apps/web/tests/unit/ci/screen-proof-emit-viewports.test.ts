import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emitScreenProof } from '../../../../../scripts/invariants/screen-proof-emit.mjs';

// JOV-18016: the smartlink-release proof measured two layout-only widths. Their
// pictures were hashed into the proof but never uploaded, so certification
// refused it. The producer now fails where the mistake is made.
describe('screen proof viewports', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'screen-proof-viewports-'));
    writeFileSync(join(root, 'desktop.png'), 'desktop');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const emit = (ids: readonly string[]) =>
    emitScreenProof({
      screenId: 'web.smartlink-release',
      headSha: 'a'.repeat(40),
      runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/1/attempts/1',
      bundle: '.',
      artifactRoot: root,
      measurements: {
        capturedAt: new Date().toISOString(),
        viewports: ids.map(id => ({
          id,
          decision: 'pass',
          rendered: true,
          axe: { violations: 0 },
          overflow: { maxHorizontalPx: 0 },
          interaction: { passed: true },
          cls: { value: 0 },
        })),
        activeFlow: { disclosure: false },
        historyProof: { separate: true, path: 'docs/VISUAL_TESTING_POLICY.md' },
        visibleActions: ['Menu', 'Listen'],
      },
    });

  it('emits a proof for the registered viewports', () => {
    expect(emit(['desktop', 'mobile']).screenId).toBe('web.smartlink-release');
  });

  it('refuses a viewport the screen does not register', () => {
    expect(() => emit(['desktop', 'mobile', 'mobile-375'])).toThrow(
      'web.smartlink-release proof has unregistered viewports: mobile-375'
    );
  });
});
