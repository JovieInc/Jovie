import { gradeReleaseRange } from './release-range-risk.mjs';

const SHA = /^[0-9a-f]{40}$/;
const FILE_LIST_CEILING = 3000;
const PAGE_SIZE = 100;
const FILE_STATUSES = new Set([
  'added',
  'removed',
  'modified',
  'changed',
  'renamed',
  'copied',
]);
const SENSITIVE_PATHS = [
  /^(\.github|\.capy|\.cursor|ops|scripts|infra|supabase)\//i,
  /(^|\/)CODEOWNERS$/i,
  /^apps\/(console|desktop|eve-pilot|extension|ios|macos|ovie)\//i,
  /^apps\/web\/app\/(?!(?:\(home\)|\(marketing\)|brand|demo|ui)\/|globals\.css$)/i,
  /^apps\/web\/components\/(account|app|dashboard|jovie|features\/(admin|chat|dashboard|library-share|profile|settings|waitlist))\//i,
  /^apps\/web\/(middleware|proxy|instrumentation|next\.config|vercel\.json)\b/i,
  /auth|sign[-_]?in|sign[-_]?up|claim|session|passkey|onboard|credential|keychain/i,
  /payment|billing|checkout|entitlement|pricing|stripe|purchase|monetiz/i,
  /audience|customer|notification|messag|inbox|retention|privacy|export|migration|schema|database|drizzle/i,
  /(^|[\/._-])(db|fan|account|contact|subscriber|member|webhook|token)s?([\/._-]|$)/i,
  /security|headers|middleware|proxy|(^|[\/._-])env(?:ironment)?([\/._-]|$)|\.sql$/i,
  /(^|\/)(package\.json|vercel\.json|next\.config\.[^/]+|wrangler\.(toml|jsonc?))$/i,
  /merge[-_]?queue|cross[-_]?family|release[-_]?controller|lane[-_]?admission|review[-_]?gate/i,
];

function isRepoPath(path) {
  return (
    typeof path === 'string' &&
    !/[\x00-\x1f\x7f\\]/u.test(path) &&
    path.split('/').every(part => part && part !== '.' && part !== '..')
  );
}

function usableCount(count) {
  return Number.isSafeInteger(count) && count > 0 && count < FILE_LIST_CEILING;
}

export function classifyCrossFamilyChanges(changedFiles, expectedHead) {
  const { baseSha, headSha, count, files } = changedFiles ?? {};
  if (
    !SHA.test(baseSha ?? '') ||
    !SHA.test(headSha ?? '') ||
    headSha !== expectedHead ||
    !usableCount(count) ||
    !Array.isArray(files) ||
    files.length !== count
  ) {
    return { sensitive: true, reason: 'changed-files-incomplete' };
  }

  const destinations = new Set();
  const paths = new Set();
  for (const row of files) {
    const { filename, status, previous_filename: previous } = row ?? {};
    if (
      !isRepoPath(filename) ||
      destinations.has(filename) ||
      !FILE_STATUSES.has(status) ||
      ((status === 'renamed' || status === 'copied' || previous != null) &&
        (!isRepoPath(previous) || previous === filename))
    ) {
      return { sensitive: true, reason: 'changed-files-unreadable' };
    }
    destinations.add(filename);
    paths.add(filename);
    if (previous) paths.add(previous);
  }

  for (const path of paths) {
    if (SENSITIVE_PATHS.some(pattern => pattern.test(path))) {
      return { sensitive: true, reason: 'sensitive-path', path };
    }
  }
  const risk = gradeReleaseRange({
    baseDeployedSha: baseSha,
    candidateSha: headSha,
    paths: [...paths],
  });
  const held = risk.paths.find(
    path => path.level === 'high' || !['safe', 'public-ui'].includes(path.class)
  );
  if (held) return { sensitive: true, reason: held.class, path: held.path };
  if (risk.unknown) return { sensitive: true, reason: 'unknown-risk' };
  return { sensitive: false, reason: 'everyday', path: files[0].filename };
}

export async function readCrossFamilyChangedFiles(pullPath, headSha, readJson) {
  const before = await readJson(pullPath);
  const count = before?.changed_files;
  const baseSha = before?.base?.sha;
  if (
    before?.head?.sha !== headSha ||
    !SHA.test(baseSha ?? '') ||
    !usableCount(count)
  ) {
    return null;
  }
  const files = [];
  for (let page = 1; page <= Math.ceil(count / PAGE_SIZE); page += 1) {
    const rows = await readJson(
      `${pullPath}/files?per_page=${PAGE_SIZE}&page=${page}`
    );
    if (
      !Array.isArray(rows) ||
      rows.length !== Math.min(PAGE_SIZE, count - files.length)
    ) {
      return null;
    }
    files.push(...rows);
  }
  const after = await readJson(pullPath);
  if (
    after?.head?.sha !== headSha ||
    after?.base?.sha !== baseSha ||
    after?.base?.ref !== before.base.ref ||
    after?.changed_files !== count
  ) {
    return null;
  }
  return { baseSha, headSha, count, files };
}

export async function readCrossFamilyInlineComments(pullPath, readJson) {
  const comments = [];
  for (let page = 1; page <= 30; page += 1) {
    const rows = await readJson(
      `${pullPath}/comments?per_page=${PAGE_SIZE}&page=${page}`
    );
    if (!Array.isArray(rows) || rows.length > PAGE_SIZE) return null;
    comments.push(...rows);
    if (rows.length < PAGE_SIZE) return comments;
  }
  return null;
}
