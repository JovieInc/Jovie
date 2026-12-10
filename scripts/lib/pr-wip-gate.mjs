// Canonical prospective capacity gate for `pr-open open`.
import { publicationClaimContext } from './lane-claim-key.mjs';
/**
 * Uses the same observed capacity as the lanes' new-issue budget. Actual calls reserve
 * quota through the shared client. Missing evidence is provisional, never a claim of
 * unlimited capacity. The final request remains bounded and provider-enforced.
 */
/**
 * @param {{ claimKey?: string | null, marketingSurface?: boolean }} [claim]
 */
export function wipAdmission(
  branch,
  execute,
  cwd,
  priority = 'default',
  claim = {}
) {
  const { claimKey, marketingSurface } = claim;
  const args = [
    'scripts/lanes/pr_wip.py',
    'admit',
    '--branch',
    branch,
    '--priority',
    priority,
  ];
  if (claimKey) args.push('--claim-key', claimKey);
  if (marketingSurface) args.push('--marketing-surface');
  const result = execute('python3', args, { cwd });
  let decision = null;
  try {
    decision = JSON.parse((result.stdout || '').trim().split('\n').pop());
  } catch {
    decision = null;
  }
  if (
    (result.status === 3 || result.status === 75) &&
    decision?.allowed === false
  )
    return {
      allowed: false,
      reason: decision.reason,
      message:
        decision.reason === 'wip-cap'
          ? `wip-cap: ${decision.wipScope === 'session' ? 'this session' : `\`${decision.producer}/\``} already owns ${decision.wipUsed ?? decision.used} open PRs (cap ${decision.wipCap ?? decision.cap}). Finish before starting: land, repair or hand off ${(decision.landFirst ?? []).map(n => `#${n}`).join(' ') || 'them'} first.`
          : decision.reason === 'claim-key-conflict'
            ? `claim-key-conflict: another open PR already owns claim key \`${decision.claimKey}\`. Land or hand off ${(decision.landFirst ?? []).map(n => `#${n}`).join(' ') || 'it'} first.`
            : `${decision.reason?.startsWith('github-') ? 'github-quota-deferred: ' : ''}${decision.reason}: current capacity defers this admission${decision.retryAt ? ` until ${new Date(decision.retryAt * 1000).toISOString()}` : ''}.`,
    };
  return {
    allowed: true,
    reason: decision?.reason ?? 'capacity-unknown',
    message:
      result.status === 0 && decision
        ? decision.known === false
          ? 'capacity unknown; existing seats and the bounded API request gate still apply'
          : null
        : `capacity observation unavailable (${(result.stderr || 'no decision').toString().trim().slice(0, 160)}); deferring capacity proof to the bounded API request gate`,
  };
}

/** The session id agents run under; pr_wip.py reads the same variables. */
export function agentSession(env = process.env) {
  const id =
    env.AGENT_SESSION_ID ||
    env.CLAUDE_CODE_SESSION_ID ||
    env.CODEX_SESSION_ID ||
    '';
  return /^[A-Za-z0-9_-]{6,128}$/.test(id) ? id : null;
}

/** Marks a new PR with its session so the per-session WIP cap can count it. */
export function withSessionMarker(body, env = process.env) {
  const id = agentSession(env);
  if (!id || body.includes('<!-- agent-session:')) return body;
  return `${body.trimEnd()}\n\n<!-- agent-session: ${id} -->\n`;
}

/**
 * Admission plus the visible override: `--wip-override "<reason>"` (12+ chars) is recorded
 * and labels the PR `wip-override` so the census can count it. Lane runs never pass it.
 */
export function wipGate(a, branch, { execute, log, record }) {
  const wip = wipAdmission(branch, execute, a.repo, a.capacityPriority, {
    claimKey: a.claimKey,
    marketingSurface: a.marketingSurface,
  });
  const override =
    !wip.allowed &&
    wip.reason === 'wip-cap' &&
    (a.wipOverride ?? '').trim().length >= 12;
  record({
    cmd: 'wip-admission',
    branch,
    allowed: wip.allowed,
    reason: wip.reason,
    priority: a.capacityPriority ?? 'default',
    ...(a.claimKey ? { claimKey: a.claimKey } : {}),
    ...(a.claimKeyPath ? { claimKeyPath: a.claimKeyPath } : {}),
    ...(override ? { override: a.wipOverride } : {}),
  });
  if (wip.message)
    log(`${wip.allowed || override ? 'warn' : 'FAIL'}  ${wip.message}`);
  const refused = !wip.allowed && !override;
  if (refused)
    log(
      wip.reason === 'wip-cap'
        ? 'Refusing to open: this agent is at its WIP cap. Land its open PRs first, or pass --wip-override "<reason>" for an urgent fix.'
        : 'Refusing to open: current capacity is unavailable. A WIP override cannot bypass quota or CI.'
    );
  return {
    refused,
    override,
    ...(refused && wip.reason !== 'wip-cap' ? { deferred: true } : {}),
  };
}

/** WIP gate plus marketing claim-key body stamp for `pr-open open`. */
export function wipGateWithClaim(
  a,
  branch,
  paths,
  body,
  { execute, log, record }
) {
  const claim = publicationClaimContext(paths, body);
  const gate = wipGate(
    {
      ...a,
      claimKey: claim.claimKey,
      claimKeyPath: claim.claimKeyPath,
      marketingSurface: claim.marketingSurface,
    },
    branch,
    { execute, log, record }
  );
  return { ...gate, publishBody: claim.body };
}
