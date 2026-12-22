/**
 * Gate auto-approval (Tim 2026-12-19: "we need a way to stop these PRs from
 * needing me"). The gate weakening detector asks this module before failing a
 * PR that lacks the codeowner label. It approves only findings that a guard in
 * the same CI run proves safe, listed in the detector config's autoApprove
 * entries, and leaves an audit trail for each approval.
 */
import { appendFileSync } from 'node:fs';

/**
 * Machine approval for findings a co-running guard proves safe (config
 * autoApprove, Tim 2026-12-19). Every finding must match an entry by kind,
 * detail and path, so the detector's own files, removed guards and watch
 * changes always stay human-approved. Returns the audit reason, or null.
 */
export function autoApproval(findings, config) {
  const entries = config.autoApprove?.entries ?? [];
  if (!findings.length || !entries.length) return null;
  const selfPaths = new Set(config.selfPaths ?? []);
  const matched = new Set();
  for (const item of findings) {
    if (selfPaths.has(item.path)) return null;
    const entry = entries.find(
      candidate =>
        candidate.kind === item.kind &&
        candidate.detail === item.detail &&
        (candidate.paths ?? []).includes(item.path)
    );
    if (!entry) return null;
    matched.add(entry.verifiedBy);
  }
  return `${config.autoApprove.receipt ?? 'auto-approval'}: verified by ${[...matched].sort().join(', ')}`;
}

/** Audit trail for every machine approval: the report with reason and findings. */
export function writeAutoApprovalSummary(env, report) {
  if (!env.GITHUB_STEP_SUMMARY) return;
  appendFileSync(
    env.GITHUB_STEP_SUMMARY,
    `### Gate auto-approval\n\n${report.replace(/^/gm, '    ')}\n`
  );
}
