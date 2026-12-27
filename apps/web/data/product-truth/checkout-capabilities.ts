/**
 * Only the reviewed job is advertised, not the entire entitlement. The registry
 * states `proofAuthorized` itself, where the lane gate reads it.
 */
export function checkoutMarketing(job: string) {
  return {
    audience: 'icp',
    supportedJobs: [job],
    contentRevision: '2026-12-26',
  } as const;
}
