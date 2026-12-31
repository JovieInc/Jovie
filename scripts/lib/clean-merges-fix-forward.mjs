/** Fix-forward linkage for verified clean merges (repair evidence, not bare # cites). */

export const FIX_FORWARD_WINDOW_HOURS = 72;
const FIX_FORWARD_SUBJECT =
  /^(fix|revert|hotfix|docs)\b|\bfollow-up\b|\bamendments?\b/iu;
const STACK_SLICE = /\b(stack(?:ed)?|slice|parent|child)\b/iu;

/**
 * @param {{ subject: string, mergeBody?: string, body?: string }} row
 */
export function isFixForwardCandidate(row) {
  const mergeText = `${row.subject}\n${row.mergeBody ?? ''}`;
  return (
    FIX_FORWARD_SUBJECT.test(row.subject) ||
    /\bfollow-up\b|\bamendments?\b|\bregression\b/iu.test(mergeText) ||
    /^revert\b/iu.test(row.subject)
  );
}

/**
 * @param {string} hay
 * @param {number} originPr
 */
export function mergeMessageReferencesOrigin(hay, originPr) {
  return (
    new RegExp(`#${originPr}\\b`).test(hay) ||
    new RegExp(`Jovie#${originPr}\\b`).test(hay) ||
    new RegExp(`JovieInc/Jovie#${originPr}\\b`).test(hay)
  );
}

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
  const hasOriginRef = mergeMessageReferencesOrigin(hay, originPr);
  if (!hasOriginRef) return null;
  if (
    !FIX_FORWARD_SUBJECT.test(laterSubject) &&
    !/^revert\b/iu.test(laterSubject)
  ) {
    return null;
  }
  if (
    /^revert\b/iu.test(laterSubject) &&
    mergeMessageReferencesOrigin(hay, originPr)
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
 * @param {Array<{ pr: number, ts: number, subject: string, mergeBody?: string, body?: string, prBody?: string, prBodyFetchStatus?: string }>} merges
 * @param {{ windowHours?: number, evidenceMode?: 'pr-body' | 'merge-message' }} [options]
 */
export function findFixForwards(
  merges,
  { windowHours = FIX_FORWARD_WINDOW_HOURS, evidenceMode = 'pr-body' } = {}
) {
  const byPr = new Map(merges.map(row => [row.pr, row]));
  const found = [];
  const evidenceUnavailable = [];
  for (const later of merges) {
    const mergeHay = `${later.subject}\n${later.mergeBody ?? later.body ?? ''}`;
    const refs = new Set(
      [
        ...mergeHay.matchAll(/#(\d{3,6})\b/gu),
        ...mergeHay.matchAll(/Jovie#(\d{3,6})\b/gu),
        ...mergeHay.matchAll(/JovieInc\/Jovie#(\d{3,6})\b/gu),
      ].map(match => Number(match[1]))
    );
    if (evidenceMode === 'pr-body' && later.prBodyFetchStatus === 'ok') {
      for (const match of [
        ...(later.prBody ?? '').matchAll(/#(\d{3,6})\b/gu),
        ...(later.prBody ?? '').matchAll(/Jovie#(\d{3,6})\b/gu),
        ...(later.prBody ?? '').matchAll(/JovieInc\/Jovie#(\d{3,6})\b/gu),
      ]) {
        refs.add(Number(match[1]));
      }
    }
    refs.delete(later.pr);
    const looksLikeFix =
      FIX_FORWARD_SUBJECT.test(later.subject) ||
      /\bfollow-up\b|\bamendments?\b|\bregression\b/iu.test(mergeHay) ||
      (later.prBodyFetchStatus === 'ok' &&
        /\bfollow-up\b|\bamendments?\b|\bregression\b/iu.test(
          later.prBody ?? ''
        ));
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

      if (evidenceMode === 'pr-body') {
        const mergeMentions = mergeMessageReferencesOrigin(mergeHay, originPr);
        const bodyOk = later.prBodyFetchStatus === 'ok';
        if (mergeMentions && looksLikeFix && !bodyOk) {
          evidenceUnavailable.push({
            originPr,
            fixPr: later.pr,
            reason: 'pr-body-unavailable',
          });
          continue;
        }
        if (!bodyOk) continue;
        const strength = classifyFixForwardRepairStrength(
          later.prBody ?? '',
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
          evidenceMode,
        });
        continue;
      }

      const strength = classifyFixForwardRepairStrength(
        later.mergeBody ?? later.body ?? '',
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
        evidenceMode,
      });
    }
  }
  return { links: found, evidenceUnavailable };
}
