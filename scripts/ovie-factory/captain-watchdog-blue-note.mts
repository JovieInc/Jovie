/** Deterministic "Needs you" / blue-note routing for captain-watchdog (JOV-17529). */

export type BlueBucket = 'none' | 'routine' | 'tim_stop';

export type BlueRoutineKind =
  | 'test_environment'
  | 'loopback_sandbox'
  | 'playwright_browser'
  | 'python_venv'
  | 'repo_install'
  | 'queue_freeze'
  | 'credit_pause'
  | 'generic_routine';

export type BlueTimStopKind =
  | 'paid_credits'
  | 'secrets'
  | 'outbound'
  | 'production_data'
  | 'live_host_security'
  | 'approved_environment'
  | 'unknown_stop';

export type BlueClassification =
  | { bucket: 'none' }
  | {
      bucket: 'routine';
      kind: BlueRoutineKind;
      summary: string;
    }
  | {
      bucket: 'tim_stop';
      kind: BlueTimStopKind;
      summary: string;
      needsTim: boolean;
    };

export type BlueNoteSignals = {
  needsYou?: boolean;
  status?: string;
  askKind?: string;
  failureText?: string;
  askText?: string;
};

const mergeText = (signals: BlueNoteSignals) =>
  [signals.askText, signals.failureText, signals.askKind, signals.status]
    .filter(Boolean)
    .join('\n')
    .trim();

const ROUTINE_ENV =
  /provide a working test environment|working test environment on gem|test environment on gem|python can create the required test environment|playwright can use webkit|make an approved gem environment available|approved gem environment|won't install software|change security or network settings|use another device|skip the checks/i;
const ROUTINE_QUEUE = /\bQUEUE_FREEZE\b|queue freeze/i;
const ROUTINE_INSTALL =
  /install (?:software|packages|browsers|webkit|chromium)|won't install software/i;

const TIM_CREDITS =
  /add credits or pick a plan|out of credits|need Capy credits|paid credits|pick a plan to resume|insufficient[_ ]credits|out of cloud machine time|none left|billing\.outofcredits/i;
const TIM_SECRETS =
  /secret|credential|api[_ ]key|password|token value|rotate.*key|read.*vault/i;
const TIM_OUTBOUND =
  /send (?:an )?email|customer|outbound|mailbox|slack message|post to (?:x|twitter)/i;
const TIM_PROD = /production data|prod data|delete.*production|live database/i;
const TIM_HOST =
  /change security|network settings|firewall|host pin|deployment binding|restart.*controller|wrangler deploy|vercel deploy --prod/i;
export function classifyBlueNote(signals: BlueNoteSignals): BlueClassification {
  const text = mergeText(signals);
  if (!signals.needsYou && signals.status !== 'waiting' && !text) {
    return { bucket: 'none' };
  }
  if (signals.askKind === 'credits' || TIM_CREDITS.test(text)) {
    return {
      bucket: 'tim_stop',
      kind: 'paid_credits',
      summary:
        'Capy org credits or cloud machine time need Tim approval before resume',
      needsTim: true,
    };
  }
  if (ROUTINE_QUEUE.test(text)) {
    return {
      bucket: 'routine',
      kind: 'queue_freeze',
      summary: 'Stale QUEUE_FREEZE assumption',
    };
  }
  if (ROUTINE_ENV.test(text)) {
    return {
      bucket: 'routine',
      kind: 'test_environment',
      summary: 'Local test environment on Gem',
    };
  }
  if (/127\.0\.0\.1|loopback|sandbox.*timeout/i.test(text)) {
    return {
      bucket: 'routine',
      kind: 'loopback_sandbox',
      summary: 'Gem sandbox blocks loopback listeners',
    };
  }
  if (/playwright|webkit[- ]?2287/i.test(text)) {
    return {
      bucket: 'routine',
      kind: 'playwright_browser',
      summary: 'Playwright WebKit browser install',
    };
  }
  if (/python|venv|virtual env/i.test(text)) {
    return {
      bucket: 'routine',
      kind: 'python_venv',
      summary: 'Python test environment / venv',
    };
  }
  if (ROUTINE_INSTALL.test(text) || /pinned dependenc/i.test(text)) {
    return {
      bucket: 'routine',
      kind: 'repo_install',
      summary: 'Repo locked package or browser install',
    };
  }
  if (TIM_SECRETS.test(text)) {
    return {
      bucket: 'tim_stop',
      kind: 'secrets',
      summary: 'Thread blocked on secrets or credentials Tim must wire',
      needsTim: true,
    };
  }
  if (TIM_OUTBOUND.test(text)) {
    return {
      bucket: 'tim_stop',
      kind: 'outbound',
      summary: 'Outbound customer or external send is a Tim Stop',
      needsTim: true,
    };
  }
  if (TIM_PROD.test(text)) {
    return {
      bucket: 'tim_stop',
      kind: 'production_data',
      summary: 'Production data change is a Tim Stop',
      needsTim: true,
    };
  }
  if (TIM_HOST.test(text) && !/won't\b/i.test(text)) {
    return {
      bucket: 'tim_stop',
      kind: 'live_host_security',
      summary: 'Live host, security or network change is a Tim Stop',
      needsTim: true,
    };
  }
  if ((signals.needsYou || signals.askKind) && text.length > 0) {
    return {
      bucket: 'tim_stop',
      kind: 'unknown_stop',
      summary: 'Unclassified Needs-you ask; treat as Tim decision',
      needsTim: true,
    };
  }
  return { bucket: 'none' };
}

export const MAX_BLUE_AUTO_STEERS = 2;

export function blueNoteSteerMessage(
  thread: string,
  classification: Extract<BlueClassification, { bucket: 'routine' }>
): string {
  const header = `Watchdog blue-note steer (${classification.kind}): do not wait on Tim. You are authorized by capy-autonomy for routine installs and handoffs. Thread ${thread}.`;
  switch (classification.kind) {
    case 'loopback_sandbox':
      return `${header}

Gem blocks 127.0.0.1 loopback (docs/agents/agent-browser.md). For one-shot reads use \`pnpm -s agent:read text - < fixture.html\`. For Storybook or port-based checks, run the same commands on GitHub-hosted Linux (not Gem). If required checks need loopback, push and let Actions run them; do not ask Tim to open the sandbox.

Clear any stale \`QUEUE_FREEZE\` assumption via repo Actions variables (see .github/MERGE_QUEUE.md) — it must be empty or 0 for enroll.`;
    case 'playwright_browser':
      return `${header}

Install Playwright's pinned WebKit from the repo root: \`pnpm --filter=@jovie/web exec playwright install --with-deps webkit\` (see .github/actions/setup-playwright). Then rerun the failing check. If Gem cannot install browsers, push and rely on CI's hosted runner.`;
    case 'python_venv':
      return `${header}

Create the test venv with the repo's pinned toolchain on an eligible runner (Gem only if Python/network policy allows; otherwise push and use GitHub Actions). Use \`pnpm install\` / documented preflight, not a custom global Python.`;
    case 'repo_install':
      return `${header}

Run \`pnpm install\` with scripts per repo policy and install Playwright browsers if the failure names them. Do not ask Tim to install software manually.`;
    case 'queue_freeze':
      return `${header}

Verify \`QUEUE_FREEZE\` is not blocking merge queue enroll (repo Actions variables; .github/MERGE_QUEUE.md) — must be empty or 0. If set to 1, note it in the PR but do not treat it as a Tim ask — file evidence only.`;
    case 'test_environment':
      return `${header}

Resume work on Gem with the device-linked workspace when available (docs/runbooks/capy-particle-1-mac-commissioning.md). Install locked deps locally, use agent:read fixtures when loopback is blocked, and run loopback-dependent tests on GitHub-hosted Linux. Do not pause for Tim unless a Tim Stop applies.`;
    case 'credit_pause':
      return `${header}

This is a credit pause — stop and wait; the watchdog will escalate to Tim via Ovie, not via another ask here.`;
    default:
      return `${header}

Follow capy-autonomy: install locked packages, use another eligible machine when Gem blocks you, and post the blocker on the charter issue only for true Tim Stops.`;
  }
}

export function factoryFailureFingerprint(
  thread: string,
  askKey: string | null
) {
  return `captain-watchdog-blue-${thread}-${askKey ?? 'none'}`;
}
