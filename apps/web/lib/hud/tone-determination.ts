import type {
  HudDeploymentState,
  HudDeployments,
  HudMetrics,
} from '@/types/hud';

/**
 * Visual tone indicators for HUD status pills.
 */
export type HudTone = 'good' | 'warning' | 'bad' | 'neutral';

/**
 * Map of deployment status to visual tone.
 */
const DEPLOYMENT_STATUS_TONE_MAP: Record<HudDeploymentState, HudTone> = {
  success: 'good',
  in_progress: 'warning',
  failure: 'bad',
  unknown: 'neutral',
  not_configured: 'neutral',
};

/**
 * Get the visual tone for deployment status.
 */
export function getDeploymentTone(deployments: HudDeployments): HudTone {
  if (deployments.availability === 'not_configured') {
    return 'neutral';
  }
  if (!deployments.current) {
    return 'neutral';
  }
  return DEPLOYMENT_STATUS_TONE_MAP[deployments.current.status] ?? 'neutral';
}

/**
 * Get the display label for deployment status.
 */
export function getDeploymentLabel(deployments: HudDeployments): string {
  if (deployments.availability === 'not_configured') {
    return 'Deploy: not configured';
  }
  if (deployments.availability === 'error') {
    return 'Deploy: error';
  }
  if (deployments.current) {
    const labels: Record<HudDeploymentState, string> = {
      success: 'successful',
      in_progress: 'in progress',
      failure: 'failed',
      unknown: 'unknown',
      not_configured: 'not configured',
    };
    return `Deploy: ${labels[deployments.current.status]}`;
  }
  return 'Deploy: unknown';
}

export function getAiOpsTone(aiOps: HudMetrics['aiOps']): HudTone {
  if (aiOps.counts.failed > 0 || aiOps.counts.blocked > 0) return 'bad';
  if (aiOps.counts.stale > 0 || aiOps.availability === 'partial') {
    return 'warning';
  }
  if (aiOps.availability === 'available') return 'good';
  return 'neutral';
}

export function getAiOpsLabel(aiOps: HudMetrics['aiOps']): string {
  if (aiOps.counts.failed > 0) return 'Failed';
  if (aiOps.counts.blocked > 0) return 'Blocked';
  if (aiOps.counts.stale > 0) return 'Stale';
  if (aiOps.counts.running > 0) return 'Running';
  if (aiOps.dispatch.available) return 'Ready';
  return 'Not configured';
}

/**
 * Get the visual tone for default alive/dead/unknown status.
 */
export function getDefaultStatusTone(
  defaultStatus: 'alive' | 'dead' | 'unknown'
): HudTone {
  if (defaultStatus === 'alive') return 'good';
  if (defaultStatus === 'dead') return 'bad';
  return 'warning';
}
