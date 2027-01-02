// Canonical prospective capacity gate for `pr-open open`.
import {
  linearClaimKey,
  publicationClaimContext,
  stampLinearKey,
} from './lane-claim-key.mjs';

/** Whose open PRs filled the cap, as the refusal names them. */
function wipOwner({ wipScope, producer }) {
  if (wipScope === 'session') return 'this session';
  if (wipScope === 'thread') return 'this Capy thread';
  if (wipScope === 'unmarked')
    return `the shared \`${producer}/\` count for PRs with no thread code`;
  return `\`${producer}/\``;
}

/**
 * Uses the same observed capacity as the lanes' new-issue budget. Actual calls reserve
 * quota through the shared client. Missing evidence is provisional, never a claim of
 * unlimited capacity. The final request remains bounded and provider-enforced.
 */
/**
 * @param {{ claimKey?: string | null, marketingSurface?: boolean, linearKey?: string, base?: string, title?: string, files?: string[] }} [claim]
 */
export function wipAdmission(
  branch,
  execute,
  cwd,
  priority = 'default',
  claim = {}
) {
  const { claimKey, marketingSurface, linearKey, base, title, files } = claim;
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
  if (linearKey !== undefined) args.push('--linear-key', linearKey);
  if (base) args.push('--base', base);
  if (title) args.push('--title', title);
  if (Array.isArray(files)) args.push('--files-json', JSON.stringify(files));
  const result = execute('python3', args, { cwd });
  let decision = null;
  try {
    decision = JSON.parse((result.stdout || '').trim().split('\n').pop());
  } catch {
    decision = null;
  }
  const decided =
    decision !== null &&
    typeof decision === 'object' &&
    ((result.status === 0 && decision.allowed !== false) ||
      ((result.status === 3 || result.status === 75) &&
        decision.allowed === false));
  // A claim (Linear key, or a marketing claim key) has no later enforcer, so admission that
  // crashed or answered garbage never admits it: a retryable refusal, not an open door
  // (pr-admission.tla.ts probe pr-open-crash-admits). Capacity alone keeps its bounded
  // request gate below.
  if (!decided && (linearKey !== undefined || (marketingSurface && claimKey)))
    return {
      allowed: false,
      reason: 'admission-unverified',
      message: `admission-unverified: the claim check did not answer (${(result.stderr || 'no decision').toString().trim().slice(0, 160)}); retry once it does.`,
    };
  if (
    (result.status === 3 || result.status === 75) &&
    decision?.allowed === false
  )
    return {
      allowed: false,
      reason: decision.reason,
      message:
        decision.reason === 'wip-cap'
          ? `wip-cap: ${wipOwner(decision)} already owns ${decision.wipUsed ?? decision.used} open PRs (cap ${decision.wipCap ?? decision.cap}). Finish before starting: land, repair or hand off ${(decision.landFirst ?? []).map(n => `#${n}`).join(' ') || 'them'} first.${decision.wipScope === 'unmarked' ? ' To be counted on your own, set AGENT_SESSION_ID to your real Capy thread code (JOVI-123) and rerun.' : ''}`
          : decision.reason === 'linear-key-required'
            ? 'linear-key-required: every new PR claims one Linear issue. Name it in the branch or title (e.g. JOV-123) or pass --linear-key JOV-123.'
            : decision.reason === 'linear-key-conflict'
              ? `linear-key-conflict: open PR ${(decision.landFirst ?? []).map(n => `#${n}`).join(' ')} already holds \`${decision.linearKey}\`. Land, repair or hand off that PR instead of opening a duplicate.`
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

// JOV-INV-052: a Linear-key claim refusal is final for this publication, never a capacity deferral.
const LINEAR_REFUSALS = new Set(['linear-key-required', 'linear-key-conflict']);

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
    linearKey: a.linearKey,
    base: a.base,
    title: a.prTitle,
    files: a.files,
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
    ...(a.linearKey !== undefined ? { linearKey: a.linearKey } : {}),
    ...(override ? { override: a.wipOverride } : {}),
  });
  if (wip.message)
    log(`${wip.allowed || override ? 'warn' : 'FAIL'}  ${wip.message}`);
  const refused = !wip.allowed && !override;
  const claimRefusal = LINEAR_REFUSALS.has(wip.reason);
  if (refused)
    log(
      wip.reason === 'wip-cap'
        ? 'Refusing to open: this agent is at its WIP cap. Land its open PRs first, or pass --wip-override "<reason>" for an urgent fix.'
        : claimRefusal
          ? 'Refusing to open: one open PR per Linear key (JOV-17473). A WIP override cannot bypass the claim.'
          : 'Refusing to open: current capacity is unavailable. A WIP override cannot bypass quota or CI.'
    );
  return {
    refused,
    override,
    ...(refused && wip.reason !== 'wip-cap' && !claimRefusal
      ? { deferred: true }
      : {}),
  };
}

/** WIP gate plus marketing and Linear claim-key body stamps for `pr-open open`. */
export function wipGateWithClaim(
  a,
  branch,
  paths,
  body,
  { execute, log, record }
) {
  const claim = publicationClaimContext(paths, body);
  const linearKey = linearClaimKey({
    explicit: a.linearKey,
    branch,
    title: a.prTitle,
  });
  const gate = wipGate(
    {
      ...a,
      claimKey: claim.claimKey,
      claimKeyPath: claim.claimKeyPath,
      marketingSurface: claim.marketingSurface,
      linearKey,
      title: a.prTitle,
      files: paths,
    },
    branch,
    { execute, log, record }
  );
  return {
    ...gate,
    publishBody: stampLinearKey(claim.body, linearKey),
    claim: {
      linearKey,
      claimKey: claim.claimKey,
      marketingSurface: claim.marketingSurface,
    },
  };
}

const REPOSITORY = 'JovieInc/Jovie';

/**
 * After the PR is created: admission read the holders, then the create acted, so two publications
 * that both read no holder both create. Each re-reads; the later PR (higher number) on the same
 * Linear key or marketing claim key closes itself, so every racer keeps the same one. The branch
 * stays. An unreadable recheck retries, then reports (it never closes on a guess).
 * @param {{ repo: string, branch: string, base?: string, linearKey?: string, claimKey?: string | null, marketingSurface?: boolean }} a
 */
export function postCreateRecheck(
  a,
  made,
  { execute, github, log, record },
  attempts = 3
) {
  const number = Number(/\/pull\/(\d+)/.exec(made?.stdout ?? '')?.[1]);
  const marketing = Boolean(a.marketingSurface && a.claimKey);
  if (made?.status !== 0 || !number || (!a.linearKey && !marketing))
    return { checked: false };
  const args = [
    'scripts/lanes/pr_wip.py',
    'recheck',
    '--pr',
    String(number),
    '--branch',
    a.branch,
  ];
  if (a.base) args.push('--base', a.base);
  if (a.linearKey) args.push('--linear-key', a.linearKey);
  if (marketing) args.push('--claim-key', a.claimKey, '--marketing-surface');
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const result = execute('python3', args, { cwd: a.repo });
    let verdict = null;
    try {
      verdict = JSON.parse((result.stdout || '').trim().split('\n').pop());
    } catch {
      verdict = null;
    }
    if (result.status === 0 && verdict?.known === true) {
      record({ cmd: 'post-create-recheck', pr: number, duplicate: false });
      return { checked: true, duplicate: false };
    }
    if (
      result.status === 3 &&
      verdict?.duplicate === true &&
      Number.isInteger(verdict.duplicateOf)
    ) {
      const survivor = verdict.duplicateOf;
      const closed = github(
        a.repo,
        [
          'pr',
          'close',
          String(number),
          '--repo',
          REPOSITORY,
          '--comment',
          `🤖 pr-open: closing as a duplicate of #${survivor}, which already holds \`${verdict.key ?? a.linearKey ?? a.claimKey}\` (one open PR per claim, JOV-17473). Both were admitted at the same moment; the older PR stays. The branch \`${a.branch}\` is kept: land or hand off #${survivor}, or move this work onto it.`,
        ],
        { once: true }
      );
      record({
        cmd: 'post-create-recheck',
        pr: number,
        duplicate: true,
        duplicateOf: survivor,
        closed: closed.status === 0,
      });
      log(
        `FAIL  duplicate: #${number} raced #${survivor} for the same claim and ${closed.status === 0 ? 'was closed' : 'could not be closed; close it by hand'}.`
      );
      return {
        checked: true,
        duplicate: true,
        duplicateOf: survivor,
        closed: closed.status === 0,
      };
    }
  }
  record({ cmd: 'post-create-recheck', pr: number, unverified: true });
  log(
    `FAIL  post-create claim recheck could not read the holders of #${number}'s claim; it stays open and may duplicate a PR opened at the same moment.`
  );
  return { checked: false, unverified: true };
}
