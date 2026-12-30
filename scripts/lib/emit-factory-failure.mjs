/**
 * Emit seam for `jovie.factory-failure/v1`. Kept off the schema module so
 * Linear intake can stamp and merge events without pulling the remediation
 * writer into every sparse workflow checkout.
 */

import {
  buildFactoryFailure,
  FACTORY_FAILURE_SCHEMA,
  validateFactoryFailure,
} from './factory-failure.mjs';
import { fileRemediationSignal } from './remediation-signal.mjs';

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Seam for any validating emitter, including later heartbeat SLA and ratchet
 * sources. Unknown source ids are accepted. Invalid events fail closed.
 * @param {unknown} input
 * @param {{ apiKey?: string, fetchImpl?: typeof fetch, now?: string }} [context]
 */
export async function emitFactoryFailure(input, context = {}) {
  const built =
    isRecord(input) && input.schema === FACTORY_FAILURE_SCHEMA
      ? validateFactoryFailure(input)
      : buildFactoryFailure({
          fingerprint: isRecord(input) ? String(input.fingerprint ?? '') : '',
          source: isRecord(input) ? String(input.source ?? '') : '',
          link: isRecord(input) ? String(input.link ?? input.runUrl ?? '') : '',
          severity:
            isRecord(input) && typeof input.severity === 'string'
              ? input.severity
              : undefined,
          owner: isRecord(input) ? String(input.owner ?? '') : '',
          firstSeen: isRecord(input) ? String(input.firstSeen ?? '') : '',
          acked: isRecord(input) ? input.acked === true : false,
          needsTim: isRecord(input) ? input.needsTim === true : false,
          now: context.now,
        });
  if (built.ok !== true)
    return { ok: false, reason: `invalid_factory_failure:${built.reason}` };
  const filed = await fileRemediationSignal({
    fingerprint: built.event.fingerprint,
    source: built.event.source,
    runUrl: built.event.link,
    detail: isRecord(input) ? String(input.detail ?? '') : '',
    factoryFailure: built.event,
    now: context.now,
    apiKey: context.apiKey,
    fetchImpl: context.fetchImpl,
  });
  return { ...filed, event: built.event };
}
