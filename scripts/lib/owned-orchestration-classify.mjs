/**
 * Semantic classifier: does a new file schedule, dispatch, or control agents/merges?
 * Path prefixes alone are insufficient (Tim freeze, JOV-18503).
 */
import { extname } from 'node:path';

/** Documentation, static config, and generated data under factory trees. */
export const PATH_DOC_OR_DATA =
  /(?:^|\/)(?:README(?:\.md)?|QUALIFICATION_[^/]+\.md)$|\.gen\.json$|(?:^|\/)[^/]*-ratchet\.json$|(?:^|\/)(?:fixtures?|__fixtures__|testdata)(?:\/|$)|\.(?:fixture|fixtures)\.(?:json|ya?ml)$/i;

/** Workflow files are in scope when they add orchestration triggers. */
export const WORKFLOW_PATH = /^\.github\/workflows\/[^/]+\.ya?ml$/;

export const LOOP_CONSTRUCT =
  /\b(?:while\s*\(|while\s+true\b|until\b|setInterval\s*\(|for\s+await\b)/;

export const SCHEDULE_TRIGGER =
  /^\s*(?:-\s*cron:|schedule:|-\s*schedule\b)|\bon:\s*\[[^\]]*\bschedule\b/i;

/** Shared control tokens; workflows omit bare merge_group (standard required-check trigger). */
export const DISPATCH_CONTROL_SOURCES = [
  '\\blane_runner\\b',
  '\\bcloud_lane_dispatch\\b',
  '\\bcloud_lane\\.route\\b',
  '\\bexecution_gate\\b',
  '\\brender_prompt\\b',
  '\\bpr_events\\b',
  '\\bred_repair\\b',
  '\\bmerge[-_]?queue[-_]?(?:backend|intake|writer)\\b',
  '\\bqueue[-_]?dequeue\\b',
  '\\brolling[-_]?ci[-_]?dispatch\\b',
  '\\bdispatch[-_]?kanban\\b',
  '\\bserialized[-_]?land\\b',
  '\\bproduction[-_]?controller\\b',
  '\\bstaging[-_]?controller\\b',
  '\\bcaptain[-_]?watchdog\\b',
  '\\bovie[-_]?dispatch\\b',
  '\\bovernight[-_]?qa[-_]?controller\\b',
  '\\bCreateAgent\\b',
  '\\bworkflow_dispatch\\b.*(?:repair|lane|dispatch|agent)',
  '\\brepository_dispatch\\b',
  '\\bgh pr (?:merge|ready)\\b',
  '\\benqueue\\b',
  '\\bdequeue\\b',
  '\\blane-fix-red\\b',
  '\\bready(?:ing)? (?:for review|PR)\\b',
  '\\bcron\\s*[=:]',
  '\\[triggers\\]\\s*\\n\\s*cron',
  '\\bwrangler\\.toml\\b[\\s\\S]*\\bcron\\b',
];

/** Starts, routes, or mutates lane/agent/merge execution (not read-only metrics). */
export const DISPATCH_CONTROL = new RegExp(
  [...DISPATCH_CONTROL_SOURCES, '\\bmerge_group\\b'].join('|'),
  'i'
);

/** Workflow bodies: merge_group alone is the normal MQ required-check hook. */
export const WORKFLOW_DISPATCH_CONTROL = new RegExp(
  DISPATCH_CONTROL_SOURCES.join('|'),
  'i'
);

/** Report-only / metrics CLIs that may read CI but do not own loops or dispatch. */
export const REPORT_ONLY_DOC =
  /\b(?:report[- ]only|read[- ]only|prints?(?:\s+to)?\s+stdout|metric(?:s)?\s+and\s+fail[- ]loud|no new loop)\b/i;

/**
 * Tokens that describe work, not a controller. An SLA helper may say
 * `heal: 're-enqueue'` without owning a queue.
 */
const WEAK_DISPATCH_SOURCES = new Set([
  '\\benqueue\\b',
  '\\bdequeue\\b',
  '\\bcron\\s*[=:]',
  '\\bready(?:ing)? (?:for review|PR)\\b',
]);

/** Named orchestration entrypoints — not generic enqueue/cron words. */
export const STRONG_DISPATCH_CONTROL = new RegExp(
  DISPATCH_CONTROL_SOURCES.filter(
    source => !WEAK_DISPATCH_SOURCES.has(source)
  ).join('|'),
  'i'
);

/** Periodic clocks. A one-shot `setTimeout` deadline is not this. */
export const PERIODIC_TIMER =
  /\bsetInterval\s*\(|\bcron(?:\.schedule|\s*\()|\bnew\s+CronJob\b|\bscheduleJob\s*\(|\bschedule\.every\b|\bthreading\.Timer\s*\(/;

const INFINITE_FOR = /\bfor\s*\(\s*;\s*;/;

/** Child processes started as workers, not a one-shot CLI. */
export const PROCESS_SPAWN =
  /\b(?:spawn(?:Sync)?|exec(?:File)?(?:Sync)?|fork)\s*\(|\bsubprocess\.(?:Popen|run|call|check_call|check_output)\s*\(/;

export const AGENT_SPAWN =
  /\b(?:CreateAgent|createAgent|spawnAgent|spawnWorker|launchAgent|forkAgent)\s*\(/;

export const CLAIM_LEASE_LOCK =
  /\b(?:acquireLease|renewLease|releaseLease|claim(?:Work|Lock|Lease|Job)|hold(?:Lock|Lease)|stealLock|withLease)\s*\(/;

export const CONTROL_LOOP_CALL =
  /\b(?:reconcile(?:Once|All|Loop)?|dispatchWork|dispatchLane|dispatchAgent|dispatchJobs|orchestrate|enqueueWork|dequeueWork|runController|controlLoop)\s*\(/;

const SLA_MATH =
  /\b(?:slaMinutes|slaMs|remainingMs|elapsedMs|percentile|p50|p95|p99|maxSilence|silenceMs|budgetMs|slaBreached|checkHeartbeatSla|validateSlaRegistry)\b/;

const SLA_OR_METRIC_NAME =
  /(?:^|\/)[^/]*(?:-sla|sla-|heartbeat-sla|ratchet-sla|-metric|metric-)[^/]*$/i;

const BINARY_EXT = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.woff',
  '.woff2',
  '.ttf',
  '.eot',
  '.pdf',
  '.zip',
  '.gz',
]);

/** @param {string} file repo-relative path */
export function isPathClearlyOutOfScope(file) {
  if (!file) return true;
  if (PATH_DOC_OR_DATA.test(file)) return true;
  const ext = extname(file).toLowerCase();
  if (BINARY_EXT.has(ext)) return true;
  return false;
}

/** Strip line and block comments so rename disguises cannot hide in names only. */
export function stripCodeComments(text) {
  return String(text ?? '')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:\\\w])\/\/[^\n]*/g, '$1')
    .replace(/(^|\n)\s*#[^\n]*/g, '$1');
}

function hasControlLoop(code) {
  return LOOP_CONSTRUCT.test(code) || INFINITE_FOR.test(code);
}

/**
 * Pure metric/SLA math: no clocks, workers, leases, or named dispatchers.
 * Filename tokens such as `factory-ratchet-sla` do not by themselves exempt
 * a file that implements orchestration behavior.
 * @param {string} file
 * @param {string} content
 */
export function isReadOnlyMetricOrSlaHelper(file, content) {
  const text = String(content ?? '');
  const code = stripCodeComments(text);
  if (PERIODIC_TIMER.test(code) || hasControlLoop(code)) return false;
  if (PROCESS_SPAWN.test(code) || AGENT_SPAWN.test(code)) return false;
  if (CLAIM_LEASE_LOCK.test(code) || CONTROL_LOOP_CALL.test(code)) return false;
  if (STRONG_DISPATCH_CONTROL.test(code)) return false;
  return (
    REPORT_ONLY_DOC.test(text) ||
    SLA_MATH.test(code) ||
    SLA_OR_METRIC_NAME.test(file)
  );
}

/**
 * What the code does: periodic clocks, controller/reconcile loops, worker
 * spawning, lease/claim/lock controllers. Independent of the filename.
 * @param {string} file
 * @param {string} content
 */
export function contentImplementsOrchestrationBehavior(file, content) {
  const text = String(content ?? '');
  if (!text.trim()) return false;
  if (WORKFLOW_PATH.test(file)) return false;
  const code = stripCodeComments(text);
  if (AGENT_SPAWN.test(code) || CLAIM_LEASE_LOCK.test(code)) return true;
  if (CONTROL_LOOP_CALL.test(code)) return true;
  if (
    PROCESS_SPAWN.test(code) &&
    (PERIODIC_TIMER.test(code) || hasControlLoop(code))
  ) {
    return true;
  }
  if (PERIODIC_TIMER.test(code) && CONTROL_LOOP_CALL.test(code)) return true;
  return false;
}

/**
 * @param {string} file
 * @param {string} content
 */
export function contentSchedulesDispatchesOrControls(file, content) {
  const text = String(content ?? '');
  if (!text.trim()) return false;

  if (WORKFLOW_PATH.test(file)) {
    const lines = text.split('\n');
    let code = '';
    for (const line of lines) {
      if (isCommentLine(line)) continue;
      if (SCHEDULE_TRIGGER.test(line)) return true;
      code += `${line}\n`;
    }
    if (WORKFLOW_DISPATCH_CONTROL.test(code)) return true;
    return false;
  }

  if (REPORT_ONLY_DOC.test(text.slice(0, 4000)) && !LOOP_CONSTRUCT.test(text)) {
    return false;
  }

  if (DISPATCH_CONTROL.test(text)) return true;

  if (LOOP_CONSTRUCT.test(text) && DISPATCH_CONTROL.test(text)) return true;

  const hasAdmissionIntake =
    /\b(?:admission|intake|claim|dispatch|orchestrat|controller|watchdog|enroll|dequeue)\b/i.test(
      text
    );
  if (LOOP_CONSTRUCT.test(text) && hasAdmissionIntake) return true;

  return false;
}

/** @param {string} line */
function isCommentLine(line) {
  return /^\s*(?:\/\/|\/\*|\*|#|--|<!--)/.test(line);
}

/**
 * @param {string} file
 * @param {string} content
 * @param {Set<string>} exceptionPaths exact paths from canon exceptions
 */
const FREEZE_GUARD_ARTIFACT =
  /^\.github\/workflows\/owned-orchestration-growth-evidence\.ya?ml$/;

export function shouldBlockNewOwnedOrchestrationFile(
  file,
  content,
  exceptionPaths
) {
  if (exceptionPaths.has(file)) return false;
  if (FREEZE_GUARD_ARTIFACT.test(file)) return false;
  if (isPathClearlyOutOfScope(file)) return false;
  if (isReadOnlyMetricOrSlaHelper(file, content)) return false;
  return (
    contentSchedulesDispatchesOrControls(file, content) ||
    contentImplementsOrchestrationBehavior(file, content)
  );
}
