import { parseAgentPrMetadata } from './agent-pr-review.mjs';

const BUILDER_SESSION_TRAILER = /^Builder-session:\s*(.+)\s*$/im;
const AGENT_SESSION_MARKER_RE = /<!--\s*agent-session:\s*(\S+)\s*-->/i;
const BC_AGENT_ID_RE =
  /^bc-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Capy thread codes from AGENT_SESSION_ID (scripts/lanes/pr-wip-policy.json). */
const CAPY_THREAD_ID_RE = /^JOVI-[1-9][0-9]*$/;

/** @param {string} session */
export function isValidBuilderSessionId(session) {
  const value = String(session ?? '').trim();
  if (!value) return false;
  if (BC_AGENT_ID_RE.test(value)) return true;
  if (CAPY_THREAD_ID_RE.test(value)) return true;
  return false;
}

function normalizeBuilderSessionId(session) {
  const value = String(session ?? '').trim();
  if (!isValidBuilderSessionId(value)) return '';
  return BC_AGENT_ID_RE.test(value) ? value.toLowerCase() : value;
}

/**
 * @param {{ body?: string, commitMessage?: string }} input
 */
export function resolveWriterAgentId(input = {}) {
  const msg = String(input.commitMessage ?? '');
  const trailer = msg.match(BUILDER_SESSION_TRAILER)?.[1]?.trim();
  const fromTrailer = normalizeBuilderSessionId(trailer);
  if (fromTrailer) return fromTrailer;
  const body = String(input.body ?? '');
  const marker = body.match(AGENT_SESSION_MARKER_RE)?.[1]?.trim();
  const fromMarker = normalizeBuilderSessionId(marker);
  if (fromMarker) return fromMarker;
  const meta = parseAgentPrMetadata(body);
  return normalizeBuilderSessionId(meta.builderSession ?? '');
}
