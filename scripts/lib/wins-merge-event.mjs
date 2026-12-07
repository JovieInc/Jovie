import {
  parseWinSection,
  validateWin,
  winFromPr,
  winSectionErrors,
} from './wins-ledger.mjs';
import { createWinInStore } from './wins-store.mjs';

const REPOSITORY = 'JovieInc/Jovie';

/**
 * Consume a GitHub pull_request payload after the caller has verified its
 * signature and event type. Use the snapshot from the close event so retries
 * see the same Win section even if the PR body changes later.
 */
export async function ingestWinsMergeEvent(
  event,
  env = process.env,
  fetchImpl = fetch
) {
  const pr = event?.pull_request;
  if (event?.action !== 'closed' || pr?.merged !== true)
    return { outcome: 'not-merged' };
  if (event.repository?.full_name?.toLowerCase() !== REPOSITORY.toLowerCase())
    return { outcome: 'other-repository' };
  if (
    pr.head?.ref?.startsWith('bot/wins-ledger-') ||
    /^chore\(wins\): record win from #\d+\b/i.test(pr.title ?? '')
  )
    return { outcome: 'ledger-generated' };

  const body = pr.body;
  if (body === undefined) return { outcome: 'incomplete-event' };
  if (body !== null && typeof body !== 'string')
    return { outcome: 'invalid-event' };
  const section = parseWinSection(body);
  if (!section.present || section.declined) return { outcome: 'no-win' };
  if (winSectionErrors(body).length) return { outcome: 'invalid-win' };
  if (
    !section.metrics.length ||
    !section.metrics.every(metric => Number.isFinite(metric.before)) ||
    (!section.pendingAfter &&
      !section.metrics.some(metric =>
        metric.better === 'lower'
          ? metric.after < metric.before
          : metric.after > metric.before
      ))
  )
    return { outcome: 'no-measurement' };

  const number = pr.number;
  const mergedAt = pr.merged_at;
  const sha = pr.merge_commit_sha;
  if (
    !Number.isSafeInteger(number) ||
    number <= 0 ||
    (event.number !== undefined && event.number !== number) ||
    typeof mergedAt !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T/.test(mergedAt) ||
    !Number.isFinite(Date.parse(mergedAt)) ||
    typeof sha !== 'string' ||
    !/^[a-f0-9]{40}$/i.test(sha)
  )
    return { outcome: 'incomplete-event' };

  const mergeSha = sha.toLowerCase();
  const eventKey = `${REPOSITORY.toLowerCase()}#${number}@${mergeSha}`;
  const win = winFromPr({ repo: REPOSITORY, number, mergedAt }, section);
  if (!win || validateWin(win).length) return { outcome: 'invalid-win' };
  Object.assign(win.prs[0], { mergeSha });
  // Keep the existing object ID so the Actions writer and receipt overlays
  // address the same record during the parity period.
  const result = await createWinInStore(win, env, fetchImpl);
  return { outcome: result, eventKey, winId: win.id };
}
