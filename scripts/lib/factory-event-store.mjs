/**
 * Seam to the factory failure and event store (CAMT-87).
 *
 * That store is not landed. This module writes hop events only through an
 * injected store or a landed CAMT-87 writer. It does not create a second store.
 */

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const HOP_EVENT_SCHEMA = 'jovie.approval-escalation-hop/v1';
export const FACTORY_FAILURE_STORE_CANDIDATES = Object.freeze([
  'scripts/lib/factory-failure-store.mjs',
  'scripts/lib/factory-event-store-writer.mjs',
]);

/**
 * Event shape for one ladder hop. CAMT-87 can ingest this as a factory event.
 *
 * @typedef {{
 *   schema: typeof HOP_EVENT_SCHEMA,
 *   source: 'approval-escalation-ladder',
 *   severity: 'P2',
 *   owner: string,
 *   link: string | null,
 *   firstSeen: string,
 *   acked: boolean,
 *   hop: 'domain-owner' | 'frontier' | 'tim',
 *   domain: string,
 *   question: string,
 *   outcome: string,
 *   model: string | null,
 * }} ApprovalEscalationHopEvent
 */

/**
 * @param {Partial<ApprovalEscalationHopEvent> & { hop: string, domain: string, question: string, outcome: string, owner: string, firstSeen: string }} input
 * @returns {ApprovalEscalationHopEvent}
 */
export function hopEvent(input) {
  return {
    schema: HOP_EVENT_SCHEMA,
    source: 'approval-escalation-ladder',
    severity: 'P2',
    owner: input.owner,
    link: input.link ?? null,
    firstSeen: input.firstSeen,
    acked: Boolean(input.acked),
    hop: /** @type {ApprovalEscalationHopEvent['hop']} */ (input.hop),
    domain: input.domain,
    question: input.question,
    outcome: input.outcome,
    model: input.model ?? null,
  };
}

/**
 * @param {string} root
 * @returns {string | null}
 */
export function landedFactoryStorePath(root) {
  for (const rel of FACTORY_FAILURE_STORE_CANDIDATES) {
    const abs = resolve(root, rel);
    if (existsSync(abs)) return abs;
  }
  return null;
}

/**
 * Append one hop. Never invents a store.
 *
 * @param {ApprovalEscalationHopEvent} event
 * @param {{
 *   store?: { append: (event: ApprovalEscalationHopEvent) => unknown },
 *   root?: string,
 * }} [options]
 */
export async function appendFactoryEvent(event, options = {}) {
  if (options.store && typeof options.store.append === 'function') {
    const written = await options.store.append(event);
    return { landed: true, seam: null, event, written };
  }
  const root = options.root ?? process.cwd();
  const landed = landedFactoryStorePath(root);
  if (landed) {
    const mod = await import(pathToFileURL(landed).href);
    const writer = mod.appendFactoryEvent ?? mod.append;
    if (typeof writer === 'function') {
      const written = await writer(event);
      return { landed: true, seam: null, event, written };
    }
  }
  return {
    landed: false,
    seam: 'camt-87-factory-failure-store',
    event,
  };
}
