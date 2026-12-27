import {
  hasParkMarker,
  ON_GREEN_MARKER,
  PARK_MARKER,
  shipIntent,
} from './auto-ready-provenance.mjs';
import { withParkReceipt } from './park-receipt.mjs';
import { stackPublicationBody } from './pr-open-stack.mjs';

const SHIP_MARKER_LINE_RE =
  /^[ \t]*<!--\s*jovie-auto-ready:\s*(?:park|on-green)\s*-->[ \t]*$/gim;

/**
 * Body flags that only feed the template or its stack lines. `--park` and
 * `--on-green` never rebuild the body, so passing one of these with them is
 * refused, not ignored.
 */
const TEMPLATE_FLAGS = Object.freeze([
  'summary',
  'blastRadiusProof',
  'metric',
  'metricAfter',
  'verifyLink',
  'claim',
  'area',
  'theme',
  'perMerge',
  'failingCommand',
  'failingRun',
  'failingLogPath',
  'customerVisible',
  'stackIntegrator',
  'stackDeadline',
]);

/**
 * `pr:open update N --park` or `--on-green` without a body file: the PR's own
 * description with only the ship marker changed. The last marker line is
 * replaced where it stands, so the text around it keeps its spacing. Returns
 * undefined when the caller did not ask for a marker-only change.
 * @param {Record<string, any>} a
 * @param {{ body?: unknown } | undefined} pr
 * @returns {string | undefined}
 */
export function markerOnlyBody(a, pr) {
  if (a.cmd === 'open' || !a.number || a.bodyFile || !(a.park || a.onGreen))
    return undefined;
  const flag = a.park ? '--park' : '--on-green';
  const body = pr?.body;
  if (typeof body !== 'string' || !body.trim())
    throw new Error(
      `target: PR #${a.number} has no readable description, so ${flag} changed nothing; pass --body-file`
    );
  if (TEMPLATE_FLAGS.some(name => a[name] !== undefined))
    throw new Error(
      `ship-intent: ${flag} keeps the live description and changes only the marker; pass --body-file to change the text too`
    );
  const marker = `<!-- ${a.park ? PARK_MARKER : ON_GREEN_MARKER} -->`;
  const last = [...body.matchAll(SHIP_MARKER_LINE_RE)].at(-1);
  const next = last
    ? body.slice(0, last.index) +
      marker +
      body.slice(last.index + last[0].length)
    : `${body.trimEnd()}\n\n${marker}\n`;
  if (!a.park && hasParkMarker(next))
    throw new Error(
      `ship-intent: PR #${a.number} has another park marker in its description, so --on-green would leave it parked; pass --body-file without it`
    );
  return next;
}

/**
 * The body to publish: the live text, or a fresh one with its stack metadata
 * and ship marker, plus the park receipt that marker needs.
 * @param {string | undefined} live
 * @param {() => string} raw
 * @param {Record<string, any>} a
 * @param {any} pr
 * @returns {string}
 */
export function publicationBody(live, raw, a, pr) {
  const body =
    live ?? shipIntent(stackPublicationBody(raw(), a, pr), a, pr?.body);
  return withParkReceipt(body, a, { prior: pr?.body });
}
