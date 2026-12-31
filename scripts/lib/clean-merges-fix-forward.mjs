/** Fix-forward linkage for verified clean merges (repair evidence, not bare # cites). */

export const FIX_FORWARD_WINDOW_HOURS = 72;
const FIX_FORWARD_SUBJECT =
  /^(fix|revert|hotfix|docs)\b|\bfollow-up\b|\bamendments?\b/iu;
const STACK_SLICE = /\b(stack(?:ed)?|slice|parent|child)\b/iu;

/**
 * @param {string} text
 * @param {number} originPr
 * @param {string} [laterSubject]
 * @returns {'confirmed' | 'possible' | null}
 */
export function classifyFixForwardRepairStrength(
  text,
  originPr,
  laterSubject = ''
) {
  const hay = `${laterSubject}\n${text}`;
  const hasOriginRef =
    new RegExp(`#${originPr}\\b`).test(hay) ||
    new RegExp(`Jovie#${originPr}\\b`).test(hay) ||
    new RegExp(`JovieInc/Jovie#${originPr}\\b`).test(hay);
  if (!hasOriginRef) return null;
  if (
    !FIX_FORWARD_SUBJECT.test(laterSubject) &&
    !/^revert\b/iu.test(laterSubject)
  ) {
    return null;
  }
  if (
    /^revert\b/iu.test(laterSubject) &&
    new RegExp(`#${originPr}\\b`).test(hay)
  ) {
    return 'confirmed';
  }
  const confirmed = [
    new RegExp(`Follow-up to\\s+(?:JovieInc/)?Jovie#${originPr}\\b`, 'i'),
    new RegExp(`\\bfollow[- ]?up\\s+to\\b[^#\\n]{0,60}#${originPr}\\b`, 'i'),
    new RegExp(`\\bSince\\s+#${originPr}\\b`, 'i'),
    new RegExp(`\\bfail(?:ed|s|ing)?\\s+since\\s+#${originPr}\\b`, 'i'),
    new RegExp(`price table from\\s+#${originPr}\\b`, 'i'),
    new RegExp(`\\bsame\\s+[^\\n]{0,80}\\s+as\\s+#${originPr}\\b`, 'i'),
    new RegExp(`\\bcarries\\s+[^\\n]{0,100}#${originPr}\\b`, 'i'),
    new RegExp(`Before:\\s*Jovie#${originPr}\\b`, 'i'),
    new RegExp(`\\bfix(?:es|ed|ing)?\\b[^#\\n]{0,40}#${originPr}\\b`, 'i'),
    new RegExp(`<!-- pr-open-target:[^>]*#${originPr}\\b`),
  ];
  if (confirmed.some(re => re.test(hay))) return 'confirmed';
  if (new RegExp(`-\\s*JOV-\\d+\\.\\s*[^\\n]*#${originPr}\\b`, 'i').test(hay)) {
    return null;
  }
  const possible = [
    new RegExp(`#${originPr}\\s+added\\s+`, 'i'),
    new RegExp(`first pull request it failed with[^#\\n]*#${originPr}\\b`, 'i'),
    new RegExp(`\\(#${originPr}\\)[^\\n]{0,80}\\bskip\\b`, 'i'),
    new RegExp(
      `\\(#${originPr}\\)[^\\n]{0,80}\\b(?:packaging|signup walk)\\b`,
      'i'
    ),
  ];
  if (possible.some(re => re.test(hay))) return 'possible';
  return null;
}

/**
 * @param {Array<{ pr: number, ts: number, subject: string, body?: string }>} merges
 */
export function findFixForwards(
  merges,
  { windowHours = FIX_FORWARD_WINDOW_HOURS } = {}
) {
  const byPr = new Map(merges.map(row => [row.pr, row]));
  const found = [];
  for (const later of merges) {
    const text = `${later.subject}\n${later.body ?? ''}`;
    const refs = new Set(
      [
        ...text.matchAll(/#(\d{3,6})\b/gu),
        ...text.matchAll(/Jovie#(\d{3,6})\b/gu),
        ...text.matchAll(/JovieInc\/Jovie#(\d{3,6})\b/gu),
      ].map(match => Number(match[1]))
    );
    refs.delete(later.pr);
    const looksLikeFix =
      FIX_FORWARD_SUBJECT.test(later.subject) ||
      /\bfollow-up\b|\bamendments?\b|\bregression\b/iu.test(text);
    if (!looksLikeFix) continue;
    if (
      STACK_SLICE.test(later.subject) &&
      !/^(fix|revert|hotfix)\b/iu.test(later.subject)
    )
      continue;
    for (const originPr of refs) {
      const origin = byPr.get(originPr);
      if (!origin) continue;
      const hours = (later.ts - origin.ts) / 3600;
      if (hours <= 0 || hours > windowHours) continue;
      const strength = classifyFixForwardRepairStrength(
        later.body ?? '',
        originPr,
        later.subject
      );
      if (!strength) continue;
      found.push({
        originPr,
        fixPr: later.pr,
        hours: Number(hours.toFixed(1)),
        kind: /^revert\b/iu.test(later.subject) ? 'revert' : 'fix-forward',
        strength,
      });
    }
  }
  return found;
}
