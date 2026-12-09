function boundedText(value) {
  if (value == null) return null;
  const text = String(value).trim();
  return text || null;
}

/** Synthetic continuity observation while prod deploy pause skips live HTTP. */
export function syntheticDeploymentPausedObservation(target) {
  const id = boundedText(target?.id);
  const url = boundedText(target?.url);
  if (!id || !url) {
    throw new Error('continuity observation requires a target id and URL');
  }
  return {
    id,
    url,
    healthy: false,
    incidentClass: 'deployment-paused',
    reason: 'vercel-deployment-paused',
    status: 503,
    providerError: 'DEPLOYMENT_PAUSED',
  };
}

export async function continuityEndpointObservations({
  prodDeployPaused,
  targets,
  fetchImpl,
  timeoutMs,
  observeTarget,
}) {
  if (prodDeployPaused) {
    return targets.map(target => syntheticDeploymentPausedObservation(target));
  }
  return Promise.all(
    targets.map(target => observeTarget(target, { fetchImpl, timeoutMs }))
  );
}
