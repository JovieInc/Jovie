/** Only the reviewed job is advertised, not the entire entitlement. */
export function checkoutMarketing(job: string) {
  return {
    audience: 'icp',
    supportedJobs: [job],
    proofAuthorized: true,
    contentRevision: '2026-12-26',
  } as const;
}
