// JOV-INV-049: shared JovieInc/ci pins are bot-maintained; drift warns, bump health enforces.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SHARED_CI_PIN_INVARIANT_ID = 'JOV-INV-049';
export const SHARED_CI_PIN_SCHEMA = 'jovie-shared-ci-pin/v1';
const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

export function validateSharedCiPinPolicy(
  registry,
  {
    companyGuardsYaml = readFileSync(
      `${REPO_ROOT}/.github/workflows/company-guards.yml`,
      'utf8'
    ),
    pinDriftGateSource = readFileSync(
      `${REPO_ROOT}/scripts/company-guards/pin-drift-gate.mjs`,
      'utf8'
    ),
    pinBumpHealthSource = readFileSync(
      `${REPO_ROOT}/scripts/company-guards/pin-bump-health.mjs`,
      'utf8'
    ),
  } = {}
) {
  const errors = [];
  const inv = registry.invariants.find(
    item => item.id === SHARED_CI_PIN_INVARIANT_ID
  );
  if (!inv || inv.lifecycle?.state !== 'adopted') {
    errors.push(`${SHARED_CI_PIN_INVARIANT_ID} missing or not adopted`);
    return errors;
  }

  const wf = companyGuardsYaml;
  if (!/^# ci-ref: [0-9a-f]{40}$/m.test(wf)) {
    errors.push('company-guards.yml missing machine ci-ref pin comment');
  }
  if (!wf.includes('pin-drift-gate.mjs')) {
    errors.push(
      'company-guards.yml must route pin drift through pin-drift-gate.mjs'
    );
  }
  if (!wf.includes('ci-pin-bump') && !wf.includes('Pin drift')) {
    errors.push('company-guards.yml missing pin drift gate step');
  }

  const gate = pinDriftGateSource;
  if (!gate.includes('evaluateBumpPrHealth')) {
    errors.push('pin-drift-gate.mjs must evaluate open bump PR health');
  }
  if (!gate.includes('requestPinBumpDispatch')) {
    errors.push(
      'pin-drift-gate.mjs must request ci pin bump dispatch on drift warn'
    );
  }

  const health = pinBumpHealthSource;
  if (!health.includes('STALE_RED_MS')) {
    errors.push('pin-bump-health.mjs missing stale red bump threshold');
  }

  return errors;
}
