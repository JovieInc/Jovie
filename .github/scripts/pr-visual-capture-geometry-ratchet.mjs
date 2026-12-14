// Split from pr-visual-review-capture.mjs to stay under the size-500 guard.
import { join } from 'node:path';
import { runShellGeometryGate } from './pr-visual-shell-geometry-gate.mjs';

/**
 * JOV-16595: fail the capture when rendered shell geometry drifts beyond baseline.
 * @param {string} outDir PR visual artifact directory
 * @returns {boolean} whether the ratchet holds
 */
export function enforceShellGeometryRatchet(outDir) {
  const geometryGate = runShellGeometryGate({
    reportPath: join(outDir, 'shell-geometry.json'),
  });
  for (const notice of geometryGate.notices)
    console.error(`::warning::Shell geometry (JOV-16595): ${notice}`);
  if (!geometryGate.ok) {
    console.error(
      `::error::Rendered shell geometry drifts beyond the JOV-16595 baseline: ${geometryGate.failures.join('; ')}. Fix the shell primitive (never per page, ASR-058), or lock relief with 'node .github/scripts/pr-visual-shell-geometry-gate.mjs --update --allow-raise "<justification>"'.`
    );
    return false;
  }
  console.log('Shell geometry ratchet holds (JOV-16595).');
  return true;
}
