/**
 * Fleet run ledger coverage for the company automation registry (JOV-17527).
 *
 * Every live automation writes the one fleet run ledger (fleet_runs, through
 * scripts/lib/fleet-ledger-client.mjs or fleet_run_ledger.py) and names the
 * agent it writes as in `ledger.agent`. Entries that predate the rule are
 * grandfathered by id in canon/fleet-ledger-exemptions.json; the paydown job
 * shrinks that list and it never grows.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const LEDGER_BASELINE_PATH = 'canon/fleet-ledger-exemptions.json';
export const LEDGER_BASELINE_SCHEMA = 'jovie-fleet-ledger-exemptions/v1';
const LEDGER_AGENT_RE = /^[a-z0-9][a-z0-9:._-]{0,79}$/;

export function loadLedgerBaseline(repoRoot) {
  return JSON.parse(readFileSync(join(repoRoot, LEDGER_BASELINE_PATH), 'utf8'));
}

/** Errors for live entries that do not declare the ledger agent they write as. */
export function validateLedgerCoverage(registry, baseline) {
  const errors = [];
  if (baseline?.schema !== LEDGER_BASELINE_SCHEMA)
    errors.push(
      `${LEDGER_BASELINE_PATH}: schema must be ${LEDGER_BASELINE_SCHEMA}`
    );
  const grandfathered = new Set(baseline?.grandfathered ?? []);
  const live = new Map(
    (registry?.entries ?? [])
      .filter(entry => entry?.status === 'live')
      .map(entry => [entry.id, entry])
  );
  const agents = new Map();
  for (const entry of live.values()) {
    const agent = entry.ledger?.agent;
    const declared = entry.ledger !== undefined;
    if (declared && !LEDGER_AGENT_RE.test(String(agent ?? '')))
      errors.push(
        `${entry.id}: ledger.agent must be a lowercase slug matching ${LEDGER_AGENT_RE}`
      );
    if (declared && agents.has(agent))
      errors.push(
        `${entry.id}: ledger.agent ${agent} is already used by ${agents.get(agent)}`
      );
    if (declared) agents.set(agent, entry.id);
    if (!declared && !grandfathered.has(entry.id))
      errors.push(
        `${entry.id}: a live automation must write the fleet run ledger and declare ledger.agent (scripts/lib/fleet-ledger-client.mjs or fleet_run_ledger.py)`
      );
  }
  return errors;
}

/**
 * Grandfathered ids that no longer need the exemption: the entry writes the
 * ledger now or is no longer live. Shrink-only: a stale id is a paydown hint,
 * never a failure, so two green PRs that each pay down an entry still combine.
 */
export function staleLedgerExemptions(registry, baseline) {
  const live = new Map(
    (registry?.entries ?? [])
      .filter(entry => entry?.status === 'live')
      .map(entry => [entry.id, entry])
  );
  return (baseline?.grandfathered ?? []).filter(
    id => !live.has(id) || live.get(id).ledger !== undefined
  );
}
