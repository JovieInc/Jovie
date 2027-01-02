/** Run and job payloads for the login matrix in remediation-detector-plans. */
export const MATRIX_SHA = 'a'.repeat(40);
export const MATRIX_SOURCE = 'e2e-full-matrix.yml:firefox';
export const MATRIX_RUN = 42;
export const MATRIX_ATTEMPT = 2;
/** @typedef {Record<string, unknown>} MatrixJobFixture */
/** @typedef {Record<string, unknown>} MatrixRunFixture */

/** @returns {MatrixRunFixture} */
export const matrixRun = () => ({
  id: MATRIX_RUN,
  run_attempt: MATRIX_ATTEMPT,
  head_sha: MATRIX_SHA,
  path: '.github/workflows/e2e-full-matrix.yml',
  event: 'repository_dispatch',
  head_branch: 'main',
  repository: { full_name: 'JovieInc/Jovie' },
});
/** @returns {MatrixJobFixture[]} */
export const matrixJobs = () =>
  [
    'Build standalone E2E server',
    ...['chromium', 'firefox'].flatMap(browser =>
      [1, 2, 3, 4].map(shard => `E2E (Chrome + Firefox) (${browser}, ${shard})`)
    ),
  ].map((name, i) => ({
    id: 100 + i,
    name,
    run_id: MATRIX_RUN,
    run_attempt: MATRIX_ATTEMPT,
    head_sha: MATRIX_SHA,
    status: 'completed',
    conclusion: 'success',
    completed_at: '2026-10-19T18:00:00Z',
  }));
