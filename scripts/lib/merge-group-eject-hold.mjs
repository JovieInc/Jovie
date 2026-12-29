// The ejector's removals leave the exact-head failure hold behind (JOV-18041).
// The hold job runs once, when the group's CI run ends. If the entry had
// others ahead of it then, the job skips (a later entry may still land it), and
// #29647 later became the front entry, was removed as unmergeable with no hold
// on record, and re-entered at the same failed head on 2026-12-24. This replays
// the hold CLI for that run after the removal, so one classifier decides.
// Runner, admission and base failures write nothing here.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOLD_SCRIPT = fileURLToPath(
  new URL('../merge-group-failure-hold.mjs', import.meta.url)
);

/**
 * The failed CI run to hold: the newest completed run on the group commit.
 * @param {Array<{id:number, status:string, conclusion:string|null}>|null|undefined} runs
 * @returns {number|null}
 */
export function failedGroupRunId(runs) {
  const latest = (runs ?? [])
    .filter(r => r?.status === 'completed' && r.conclusion !== 'cancelled')
    .sort((a, b) => b.id - a.id)[0];
  return latest?.conclusion === 'failure' ? latest.id : null;
}

/**
 * @param {string} repo
 * @param {number} runId
 */
export function replayFailureHold(repo, runId, exec = execFileSync) {
  const dir = mkdtempSync(join(tmpdir(), 'eject-hold-'));
  try {
    const eventPath = join(dir, 'event.json');
    writeFileSync(
      eventPath,
      JSON.stringify({
        repository: { full_name: repo },
        workflow_run: { id: runId },
      })
    );
    const out = String(
      exec(
        process.execPath,
        [HOLD_SCRIPT, '--event-path', eventPath, '--own-failure-only'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }
      )
    );
    console.log(`eject-hold ${out.trim()}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Never throws: the entry is already out of the queue, and the ejector's
 * remaining steps must still run. A failed write is a visible warning.
 * @param {{ api: (path: string, priority?: string) => Promise<any>, repo: string, head: {number:number, sha?:string|null} }} input
 */
export async function holdEjectedHead(
  { api, repo, head },
  replay = replayFailureHold
) {
  if (!head.sha) return;
  try {
    const out = await api(
      `repos/${repo}/actions/workflows/ci.yml/runs?event=merge_group&head_sha=${head.sha}&per_page=20`,
      'repair'
    );
    const runId = failedGroupRunId(out?.workflow_runs);
    if (runId) replay(repo, runId);
  } catch (error) {
    console.error(
      `::warning::eject-hold-unrecorded: #${head.number}: ${String(error?.message ?? error).slice(0, 300)}`
    );
  }
}
