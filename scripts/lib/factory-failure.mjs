/**
 * Factory failure event (`jovie.factory-failure/v1`).
 *
 * One structured event on the existing Linear remediation issue. Heartbeat SLA
 * and ratchet emitters call `emitFactoryFailure`; this module does not own
 * those registries. HUD, push, and founder-text escalate read the same shape
 * later. Founder text stays on the existing Photon path.
 */

export const FACTORY_FAILURE_SCHEMA = 'jovie.factory-failure/v1';
export const FACTORY_FAILURE_MARKER = '<!-- jovie.factory-failure/v1 -->';
export const FACTORY_FAILURE_HEADING = '## Factory failure';

const SEVERITIES = new Set(['P0', 'P1', 'P2']);
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Default repair owner for a remediation source. Callers may override.
 * @param {string} source
 */
export function defaultFactoryFailureOwner(source) {
  const value = String(source ?? '');
  if (
    /production-controller|production-release|production-continuity|production-monitor/.test(
      value
    )
  )
    return 'symphony-release';
  if (/main-health|main-red-eject/.test(value)) return 'summer';
  return 'gem-ci-repair';
}

/**
 * Default severity. Existing remediations stay P1 unless the fingerprint is a
 * production or main-health class.
 * @param {string} fingerprint
 * @param {string} source
 */
export function defaultFactoryFailureSeverity(fingerprint, source) {
  const key = `${fingerprint ?? ''} ${source ?? ''}`;
  if (
    /production-monitor|production-controller|main-health|main-red-eject/.test(
      key
    )
  )
    return 'P0';
  return 'P1';
}

/**
 * @param {unknown} input
 * @returns {{ ok: true, event: FactoryFailureEvent } | { ok: false, reason: string }}
 */
export function validateFactoryFailure(input) {
  if (!isRecord(input)) return { ok: false, reason: 'not_object' };
  if (input.schema !== FACTORY_FAILURE_SCHEMA)
    return { ok: false, reason: 'schema' };
  const source = text(input.source);
  const owner = text(input.owner);
  const link = text(input.link);
  const fingerprint = text(input.fingerprint);
  const firstSeen = text(input.firstSeen);
  if (!source) return { ok: false, reason: 'source' };
  if (typeof input.severity !== 'string' || !SEVERITIES.has(input.severity))
    return { ok: false, reason: 'severity' };
  if (!owner) return { ok: false, reason: 'owner' };
  if (!link) return { ok: false, reason: 'link' };
  if (!fingerprint) return { ok: false, reason: 'fingerprint' };
  if (!ISO_RE.test(firstSeen)) return { ok: false, reason: 'firstSeen' };
  if (typeof input.acked !== 'boolean') return { ok: false, reason: 'acked' };
  return {
    ok: true,
    event: {
      schema: FACTORY_FAILURE_SCHEMA,
      source,
      severity: /** @type {'P0' | 'P1' | 'P2'} */ (input.severity),
      owner,
      link,
      firstSeen,
      acked: input.acked,
      fingerprint,
      needsTim: input.needsTim === true,
    },
  };
}

/**
 * @typedef {{
 *   schema: typeof FACTORY_FAILURE_SCHEMA,
 *   source: string,
 *   severity: 'P0' | 'P1' | 'P2',
 *   owner: string,
 *   link: string,
 *   firstSeen: string,
 *   acked: boolean,
 *   fingerprint: string,
 *   needsTim: boolean,
 * }} FactoryFailureEvent
 */

/**
 * @param {{
 *   fingerprint: string,
 *   source: string,
 *   link?: string,
 *   runUrl?: string,
 *   severity?: string,
 *   owner?: string,
 *   firstSeen?: string,
 *   acked?: boolean,
 *   needsTim?: boolean,
 *   now?: string,
 * }} input
 */
export function buildFactoryFailure(input) {
  const fingerprint = text(input.fingerprint);
  const source = text(input.source);
  const link =
    text(input.link) || text(input.runUrl) || '(run url unavailable)';
  const now = text(input.now) || new Date().toISOString();
  return validateFactoryFailure({
    schema: FACTORY_FAILURE_SCHEMA,
    source,
    severity:
      input.severity ?? defaultFactoryFailureSeverity(fingerprint, source),
    owner: text(input.owner) || defaultFactoryFailureOwner(source),
    link,
    firstSeen: text(input.firstSeen) || now,
    acked: input.acked === true,
    fingerprint,
    needsTim: input.needsTim === true,
  });
}

/**
 * JSON block stamped onto a Linear remediation body.
 * @param {{
 *   fingerprint: string,
 *   source: string,
 *   runUrl?: string,
 *   factoryFailure?: unknown,
 *   now?: string,
 * }} input
 */
export function factoryFailureBlock(input) {
  const built = input.factoryFailure
    ? validateFactoryFailure(input.factoryFailure)
    : buildFactoryFailure(input);
  return built.ok ? renderFactoryFailure(built.event) : '';
}

/** @param {FactoryFailureEvent} event */
export function renderFactoryFailure(event) {
  return [
    '',
    FACTORY_FAILURE_HEADING,
    FACTORY_FAILURE_MARKER,
    '```json',
    JSON.stringify(event, null, 2),
    '```',
  ].join('\n');
}

/**
 * @param {string | null | undefined} description
 * @returns {{ ok: true, event: FactoryFailureEvent } | { ok: false, reason: string }}
 */
export function parseFactoryFailure(description) {
  const body = String(description ?? '');
  const marker = body.indexOf(FACTORY_FAILURE_MARKER);
  if (marker < 0) return { ok: false, reason: 'missing' };
  const fence = body.indexOf('```json', marker);
  if (fence < 0) return { ok: false, reason: 'missing_json' };
  const start = fence + '```json'.length;
  const end = body.indexOf('```', start);
  if (end < 0) return { ok: false, reason: 'unclosed_json' };
  try {
    return validateFactoryFailure(JSON.parse(body.slice(start, end)));
  } catch {
    return { ok: false, reason: 'invalid_json' };
  }
}

function replaceFactoryFailureBlock(description, event) {
  const rendered = renderFactoryFailure(event).trimStart();
  const body = String(description ?? '');
  const marker = body.indexOf(FACTORY_FAILURE_MARKER);
  if (marker < 0) return `${body.trimEnd()}\n${renderFactoryFailure(event)}\n`;
  const heading = body.lastIndexOf(FACTORY_FAILURE_HEADING, marker);
  if (heading < 0) return `${body.trimEnd()}\n\n${rendered}\n`;
  const after = body.indexOf('```', body.indexOf('```json', marker) + 7);
  const end = after < 0 ? body.length : after + 3;
  return `${body.slice(0, heading).trimEnd()}\n\n${rendered}${body.slice(end)}`;
}

/**
 * Keep first-seen and an existing ack when a red remediation is updated.
 * @param {string | null | undefined} previousDescription
 * @param {string} nextDescription
 */
export function mergeFactoryFailureOnUpdate(
  previousDescription,
  nextDescription
) {
  const next = parseFactoryFailure(nextDescription);
  if (!next.ok) return nextDescription;
  const previous = parseFactoryFailure(previousDescription);
  if (!previous.ok) return nextDescription;
  return replaceFactoryFailureBlock(previousDescription, {
    ...next.event,
    firstSeen: previous.event.firstSeen,
    acked: previous.event.acked === true ? true : next.event.acked,
  });
}
