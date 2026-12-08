/**
 * JOV-17039: summarize billed runner minutes for one merge_group CI run.
 * GitHub bills each job by ceil(duration_seconds / 60).
 */

/**
 * @typedef {{ id: number, name: string, conclusion: string | null, started_at: string | null, completed_at: string | null, durationSeconds: number | null, billedMinutes: number }} MergeGroupJobSample
 */

const SHORT_THRESHOLD_SEC = 30;

/**
 * @param {{ started_at?: string | null, completed_at?: string | null }} job
 * @returns {number | null}
 */
export function jobDurationSeconds(job) {
  if (!job.started_at || !job.completed_at) return null;
  const ms = Date.parse(job.completed_at) - Date.parse(job.started_at);
  if (!Number.isFinite(ms) || ms < 0) return null;
  return Math.round(ms / 1000);
}

/**
 * @param {number | null} durationSeconds
 * @returns {number}
 */
export function billedMinutesForJob(durationSeconds) {
  if (durationSeconds == null || durationSeconds <= 0) return 0;
  return Math.ceil(durationSeconds / 60);
}

/**
 * @param {Array<{ id: number, name: string, conclusion?: string | null, started_at?: string | null, completed_at?: string | null }>} jobs
 * @returns {{ runJobs: number, billedMinutes: number, shortJobs: number, jobs: MergeGroupJobSample[] }}
 */
export function summarizeMergeGroupRunJobs(jobs) {
  const samples = (jobs ?? []).map(job => {
    const durationSeconds = jobDurationSeconds(job);
    return {
      id: job.id,
      name: job.name,
      conclusion: job.conclusion ?? null,
      started_at: job.started_at ?? null,
      completed_at: job.completed_at ?? null,
      durationSeconds,
      billedMinutes: billedMinutesForJob(durationSeconds),
    };
  });
  const billedMinutes = samples.reduce((sum, j) => sum + j.billedMinutes, 0);
  const shortJobs = samples.filter(
    j => j.durationSeconds != null && j.durationSeconds < SHORT_THRESHOLD_SEC
  ).length;
  return {
    runJobs: samples.length,
    billedMinutes,
    shortJobs,
    jobs: samples,
  };
}
