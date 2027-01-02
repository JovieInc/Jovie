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
  return contentSchedulesDispatchesOrControls(file, content);
}
