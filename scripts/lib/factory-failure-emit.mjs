/** Slim factory-failure emit surface (CAMT-87) without heal/ratchet dependencies. */
import {
  applyRemediationDecisionWithRetry,
  remediationIntakeDisabled,
} from './remediation-signal.mjs';

export const FACTORY_FAILURE_SCHEMA = 'jovie.factory-failure/v1';
export const SEVERITIES = Object.freeze(['P0', 'P1', 'P2']);

function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function validateFactoryFailure(event) {
  const errors = [];
  if (!event || typeof event !== 'object' || Array.isArray(event))
    return ['event must be an object'];
  if (event.schema !== FACTORY_FAILURE_SCHEMA)
    errors.push(`schema must be ${FACTORY_FAILURE_SCHEMA}`);
  for (const field of [
    'source',
    'severity',
    'owner',
    'link',
    'firstSeen',
    'fingerprint',
  ]) {
    if (!nonEmpty(event[field])) errors.push(`${field} is required`);
  }
  if (event.severity !== undefined && !SEVERITIES.includes(event.severity))
    errors.push('severity must be P0|P1|P2');
  if (typeof event.acked !== 'boolean') errors.push('acked must be a boolean');
  if (typeof event.needsTim !== 'boolean')
    errors.push('needsTim must be a boolean');
  if (event.firstSeen && !Number.isFinite(Date.parse(event.firstSeen)))
    errors.push('firstSeen must be an ISO timestamp');
  return errors;
}

export function factoryFailureDetail(event) {
  return [
    `schema: ${FACTORY_FAILURE_SCHEMA}`,
    `source: ${event.source}`,
    `severity: ${event.severity}`,
    `owner: ${event.owner}`,
    `link: ${event.link}`,
    `firstSeen: ${event.firstSeen}`,
    `acked: ${event.acked}`,
    `needsTim: ${event.needsTim}`,
    event.detail ? `detail: ${event.detail}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildFactoryFailure({
  source,
  severity = 'P1',
  owner = 'jovie-ci',
  link,
  firstSeen = new Date().toISOString(),
  acked = false,
  fingerprint,
  needsTim = false,
  detail = '',
}) {
  return {
    schema: FACTORY_FAILURE_SCHEMA,
    source,
    severity,
    owner,
    link,
    firstSeen,
    acked,
    fingerprint,
    needsTim,
    detail,
  };
}

export const CAPY_CREDIT_STALL_FINGERPRINT =
  'factory-capy-cloud-credits-exhausted';

/**
 * @param {{ link: string, detail?: string, source?: string, firstSeen?: string }} input
 */
export function buildCapyCreditStallFailure({
  link,
  detail = '',
  source = 'ovie-factory:capy-cloud-credits',
  firstSeen = new Date().toISOString(),
}) {
  return buildFactoryFailure({
    source,
    severity: 'P0',
    owner: 'tim',
    link,
    firstSeen,
    fingerprint: CAPY_CREDIT_STALL_FINGERPRINT,
    needsTim: true,
    detail,
  });
}

/**
 * @param {object} event
 * @param {Parameters<typeof emitFactoryFailure>[1]} [options]
 */
export async function emitCapyCreditStallFailure(event, options) {
  return emitFactoryFailure(event, options);
}

/**
 * @param {object} event
 * @param {{ action?: string, apiKey?: string, fetchImpl?: typeof fetch, env?: NodeJS.ProcessEnv }} [options]
 */
export async function emitFactoryFailure(
  event,
  {
    action = 'red',
    apiKey = process.env.LINEAR_API_KEY,
    fetchImpl,
    env = process.env,
  } = {}
) {
  const errors = validateFactoryFailure(event);
  if (errors.length > 0) {
    return { ok: false, action: 'invalid', errors, event };
  }
  if (remediationIntakeDisabled(env) || !apiKey) {
    return {
      ok: true,
      action: 'dry-run',
      reason: remediationIntakeDisabled(env)
        ? 'intake_disabled'
        : 'missing_linear_api_key',
      event,
    };
  }
  const decision =
    action === 'green'
      ? { action: 'green', fingerprint: event.fingerprint }
      : {
          action: 'red',
          fingerprint: event.fingerprint,
          detail: factoryFailureDetail(event),
        };
  const result = await applyRemediationDecisionWithRetry(decision, {
    fingerprint: event.fingerprint,
    source: event.source,
    runUrl: event.link,
    detail: factoryFailureDetail(event),
    apiKey,
    fetchImpl,
  });
  return { ...result, event };
}
