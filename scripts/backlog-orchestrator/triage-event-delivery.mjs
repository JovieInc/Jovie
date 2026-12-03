import { createHash } from 'node:crypto';

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LINEAR_UPDATED_AT =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

export function parseTriageEvent(event) {
  const payload = event?.client_payload;
  if (
    event?.action !== 'linear_triage_assess' ||
    payload?.team_key !== 'JOV' ||
    !['Triage', 'Backlog'].includes(payload?.state_name) ||
    !['create', 'update'].includes(payload?.action) ||
    !UUID.test(payload?.issue_id ?? '') ||
    !/^JOV-\d+$/.test(payload?.issue_identifier ?? '') ||
    (payload?.state_name === 'Backlog' &&
      (typeof payload.issue_updated_at !== 'string' ||
        !LINEAR_UPDATED_AT.test(payload.issue_updated_at) ||
        !Number.isFinite(Date.parse(payload.issue_updated_at))))
  ) {
    throw new Error('invalid-linear-triage-event');
  }
  return {
    issueId: payload.issue_id,
    identifier: payload.issue_identifier,
    deliveryId: createHash('sha256')
      .update(
        String(
          payload.delivery_id ||
            `${payload.issue_id}:${payload.issue_updated_at || ''}`
        )
      )
      .digest('hex'),
    ...(payload.state_name === 'Backlog'
      ? {
          expectedState: 'Backlog',
          expectedLinearUpdatedAt: payload.issue_updated_at,
          fenceLegacyGovernor: true,
          observeLegacyWorkflowDrain: true,
        }
      : {}),
  };
}
