/**
 * Reduce app-server output to a non-secret failure class. Raw output is never
 * returned or persisted.
 */
export function classifyAppServerObservation({
  exitCode,
  signal = null,
  output = '',
}) {
  const text = String(output || '').toLowerCase();
  // Prefer usage-blocked over generic rate_limited when the provider names a
  // model/credit block (Gemini usage-blocked, credits exhausted). Tim chooses
  // the next model; do not treat this as a tier-escalation trigger.
  if (
    /\b(usage[-\s]?blocked|credits?\s+exhausted|gemini.{0,40}blocked|model.{0,40}usage[-\s]?blocked)\b/.test(
      text
    )
  )
    return { kind: 'usage_blocked' };
  if (/\b(429|rate.?limit|quota|usage limit|too many requests)\b/.test(text))
    return { kind: 'rate_limited' };
  if (
    /\b(not logged in|login required|authentication required|unauthorized|account unavailable|invalid api key)\b/.test(
      text
    )
  )
    return { kind: 'account_unavailable' };
  if (
    /\bmodel\b.{0,80}\b(unavailable|not found|not supported|no access|access denied)\b/.test(
      text
    )
  )
    return { kind: 'model_unavailable' };
  if (
    /\b(vitest|pytest|unittest|pnpm\s+(?:run\s+)?test|npm\s+(?:run\s+)?test|xcodebuild\b.{0,40}\btest)\b/.test(
      text
    ) &&
    /\b(exit(?:code| code)?|status|returncode)["':=\s]+[1-9]\d*\b/.test(text)
  )
    return { kind: 'test_failure' };
  if (Number(exitCode) === 0 && !signal) return { kind: 'process_completed' };
  return { kind: 'process_failure' };
}
