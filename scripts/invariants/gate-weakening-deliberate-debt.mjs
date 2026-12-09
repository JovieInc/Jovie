/**
 * JOV-17157 deliberate tech-debt preflight composed into gate-weakening-detector.
 */
import { checkDeliberateTechDebt } from '../deliberate-tech-debt-gate.mjs';

/**
 * @param {{ repoRoot: string, eventName?: string, body: string, labels: string[], baseRef: string, stdout: { write: (chunk: string) => void } }} options
 * @returns {number | null} Process exit code when disclosure fails; null to continue gate scan.
 */
export function runDeliberateTechDebtPreflight(options) {
  const debt = checkDeliberateTechDebt({
    repoRoot: options.repoRoot,
    eventName: options.eventName,
    body: options.body,
    labels: options.labels,
    baseRef: options.baseRef,
  });
  if (debt.code === 0) return null;
  options.stdout.write(`${debt.reason}\n`);
  return debt.code;
}
