// Only inbound campaign fields belong on a tap. DSP defaults describe the
// outbound handoff, and other query parameters may grant private access.
export function visitUtmParams(
  entries: Iterable<[string, unknown]>
): Record<string, string> | undefined {
  const tags: Record<string, string> = {};
  for (const [name, value] of entries) {
    if (!name.startsWith('utm_') || typeof value !== 'string') continue;
    const trimmed = value.trim();
    if (trimmed) tags[name] ??= trimmed;
  }
  return Object.keys(tags).length ? tags : undefined;
}
