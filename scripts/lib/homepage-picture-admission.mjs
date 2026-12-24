// api-budget: github-actions-token 120/hr - one check-runs read per head that reaches enqueue in green enroll (about 100 runs/hr, at most one such head each) or victim rearm; one annotations read only when that run is red
// api-budget: github-app-core 20/hr - the latest homepage baseline commit and its pull request, read only for a head whose run reports a real picture difference
// JOV-18042: count the PR-side homepage picture check at queue entry.
// Design Match's "Homepage snapshot carried" job renders the same spec the
// queue compares (ci.yml Visual Snapshot Compare) and names its failure kind
// with one annotation. Only a real picture difference on this exact head,
// with no newer homepage baselines on main, keeps the head out. A capture
// error, a cancelled or unfinished run, no run, or an unreadable result
// admits as before and is logged. The queue's own compare is unchanged.
export const HOMEPAGE_CHECK_NAME = 'Homepage snapshot carried';
export const PICTURE_DIFFERS_TITLE = 'Homepage picture differs';
export const HOMEPAGE_BASELINE_PATH =
  'apps/web/tests/e2e/__snapshots__/visual-regression.spec.ts';

const SHA = /^[0-9a-f]{40}$/u;

export function latestHomepageRun(checkRuns, headSha) {
  const head = String(headSha ?? '').toLowerCase();
  const runs = (checkRuns ?? []).filter(
    run =>
      run?.name === HOMEPAGE_CHECK_NAME &&
      String(run.head_sha ?? '').toLowerCase() === head
  );
  runs.sort(
    (a, b) =>
      Date.parse(b.started_at ?? 0) - Date.parse(a.started_at ?? 0) ||
      Number(b.id ?? 0) - Number(a.id ?? 0)
  );
  return runs[0] ?? null;
}

export function pictureDiffers(annotations) {
  return (annotations ?? []).some(
    note =>
      note?.title === PICTURE_DIFFERS_TITLE &&
      note.annotation_level === 'failure'
  );
}

export function homepagePictureVerdict({
  run,
  annotations = undefined,
  baselineChangedOnMain = undefined,
}) {
  const admit = reason => ({
    action: 'admit',
    reason,
    runUrl: run?.html_url ?? null,
  });
  if (!run) return admit('no-run');
  if (run.status !== 'completed') return admit(`not-finished:${run.status}`);
  if (run.conclusion === 'success') return admit('match');
  if (run.conclusion !== 'failure')
    return admit(`not-judged:${run.conclusion}`);
  if (!Array.isArray(annotations)) return admit('unreadable:annotations');
  if (!pictureDiffers(annotations)) return admit('capture-error');
  if (baselineChangedOnMain === true)
    return admit('stale-red:baseline-changed-on-main');
  if (baselineChangedOnMain !== false)
    return admit('unreadable:baseline-merge-time');
  return {
    action: 'refuse',
    reason: 'homepage-picture-differs',
    runUrl: run.html_url ?? null,
  };
}

export function refusalMessage(prNumber, headSha, verdict) {
  return `#${prNumber}@${headSha} homepage picture differs from the committed baseline (${verdict.runUrl ?? 'no run url'}); the queue would eject it. Admits again on a new head, a green rerun of ${HOMEPAGE_CHECK_NAME}, or new homepage baselines on main.`;
}

// Queue commits carry the time the PR was queued, not merged, so a commit
// date cannot order a baseline change against the red run. The latest
// baseline commit's PR merged_at can. No baseline commit: nothing changed.
// No merged PR or an unreadable time: undefined, which admits.
export function baselineChangedAfterRun(run, commits, pulls) {
  if (!Array.isArray(commits)) return undefined;
  if (commits.length === 0) return false;
  const mergedAt = Array.isArray(pulls)
    ? pulls.map(pr => Date.parse(pr?.merged_at ?? '')).find(Number.isFinite)
    : undefined;
  const startedAt = Date.parse(run?.started_at ?? '');
  if (!Number.isFinite(mergedAt) || !Number.isFinite(startedAt))
    return undefined;
  return mergedAt > startedAt;
}

// Load the API client only when a homepage read needs it, once per run. A
// failed load rejects that read, which admits like any other read error, so
// it can never stop enrollment of other heads.
/**
 * @param {{
 *   load: () => Promise<{ createGitHubClient: (options: { token?: string }) => { rest: (method: string, path: string, body: undefined, call: object) => Promise<{ json: () => any }> } }>,
 *   checksToken?: string,
 *   pullsToken?: string,
 *   call: object,
 * }} options
 */
export function lazyHomepageReaders({ load, checksToken, pullsToken, call }) {
  let clients;
  const clientsOnce = () =>
    (clients ??= Promise.resolve()
      .then(() => load())
      .then(({ createGitHubClient }) => ({
        checks: createGitHubClient({ token: checksToken }),
        pulls: createGitHubClient({ token: pullsToken }),
      })));
  const reader = key => async path => {
    const client = (await clientsOnce())[key];
    return (await client.rest('GET', path, undefined, call)).json();
  };
  return { checksRequest: reader('checks'), request: reader('pulls') };
}

// request(path) and checksRequest(path) resolve to parsed JSON for a GET on
// the REST API; checksRequest reads check runs and needs checks: read,
// request reads commits and their pull requests. Any read failure admits:
// the queue's compare still judges the head.
export async function readHomepagePictureVerdict({
  request,
  checksRequest = request,
  repository,
  headSha,
}) {
  const head = String(headSha ?? '').toLowerCase();
  if (!SHA.test(head))
    return { action: 'admit', reason: 'unreadable:head', runUrl: null };
  try {
    const listed = await checksRequest(
      `/repos/${repository}/commits/${head}/check-runs?check_name=${encodeURIComponent(HOMEPAGE_CHECK_NAME)}&filter=all&per_page=100`
    );
    const run = latestHomepageRun(listed?.check_runs, head);
    if (!run || run.status !== 'completed' || run.conclusion !== 'failure') {
      return homepagePictureVerdict({ run });
    }
    let annotations;
    try {
      annotations = await checksRequest(
        `/repos/${repository}/check-runs/${run.id}/annotations?per_page=100`
      );
    } catch {
      annotations = undefined;
    }
    if (!pictureDiffers(annotations)) {
      return homepagePictureVerdict({ run, annotations });
    }
    let baselineChangedOnMain;
    try {
      const commits = await request(
        `/repos/${repository}/commits?sha=main&path=${encodeURIComponent(HOMEPAGE_BASELINE_PATH)}&per_page=1`
      );
      const sha = Array.isArray(commits) ? commits[0]?.sha : undefined;
      const pulls = SHA.test(String(sha ?? ''))
        ? await request(`/repos/${repository}/commits/${sha}/pulls`)
        : undefined;
      baselineChangedOnMain = baselineChangedAfterRun(run, commits, pulls);
    } catch {
      baselineChangedOnMain = undefined;
    }
    return homepagePictureVerdict({ run, annotations, baselineChangedOnMain });
  } catch (error) {
    return {
      action: 'admit',
      reason: `unreadable:${String(error?.message ?? error).slice(0, 80)}`,
      runUrl: null,
    };
  }
}
