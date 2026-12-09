/** Shared incident dedupe groups (extracted for size-500 budget). */
export const INCIDENT_GROUPS = {
  'production-not-promoted': {
    canonical: 'production-monitor-vercel-deploy',
    canonicalSource: 'production-release.yml',
    resolvers: ['production-monitor-continuity'],
    members: [
      'production-monitor-vercel-deploy',
      'production-monitor-continuity',
      'production-monitor-controller-health',
      'automation-liveness-derived-jovie-production-promotion',
      'automation-liveness-derived-jovie-production-lag-2h',
      'automation-liveness-derived-jovie-production-lag-10-commits',
    ],
  },
  'prod-blocking-shipping-stall': {
    canonical: 'automation-liveness-derived-jovie-prod-blocking-shipping-stall',
    canonicalSource: 'automation-liveness.yml',
    resolvers: ['github:jovie:merge-queue-green-enroll'],
    members: ['automation-liveness-derived-jovie-prod-blocking-shipping-stall'],
  },
};
