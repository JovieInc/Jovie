/** The step checks of the JOV-INV-046 dead-end scanner (JOV-18361). */
import type { DeadEndFinding } from './dead-ends';

export const OPT_OUT = /dead-end-ok:\s*\S+/;

export function lineOf(source: string, index: number): number {
  return source.slice(0, index).split('\n').length;
}

/** Step names that mean we already sent or showed the person something. */
const GIVEN_STEP =
  /^(?:otp|code|verify|verification|locked|sent|(?:link|code|email)[-_]?sent|check[-_]?(?:your[-_]?)?(?:email|inbox|phone|mail)|pending[-_]confirmation|(?:show|reveal)[-_]?(?:secret|token|key))$/i;
const STEP_STATE =
  /const\s*\[\s*(\w+)\s*,\s*(set\w+)\s*\]\s*=\s*useState(?:<([^>(]+)>)?\s*\(/g;
const TYPE_ALIAS =
  /\btype\s+(\w+)\s*=([\s\S]*?);\s*(?=\n\s*(?:\n|const|let|type|interface|function|export|\/)|$)/g;
/** Anything that survives a reload, or a parent that owns the step. */
const KEPT_ACROSS_RELOAD =
  /\b(?:(?:use)?[kK]ept\w*Step|sessionStorage|localStorage|useSearchParams|useQueryState|searchParams)\b|history\.(?:push|replace)State/;

const stepNames = (type: string) =>
  [...type.matchAll(/'([\w-]+)'/g)].map(match => match[1] ?? '');

/**
 * You can leave any step and come back, and what we gave you is still there.
 * Finds component state that walks through steps and reaches one where we sent
 * or showed something, then asks for a way back to the first step and for
 * something that outlives a reload.
 */
export function scanSteps(path: string, source: string): DeadEndFinding[] {
  if (!path.endsWith('.tsx')) return [];
  const findings: DeadEndFinding[] = [];
  const lines = source.split('\n');
  const aliases = new Map<string, string>();
  for (const match of source.matchAll(TYPE_ALIAS))
    aliases.set(match[1] ?? '', match[2] ?? '');
  for (const match of source.matchAll(STEP_STATE)) {
    const type = (match[3] ?? '').trim();
    const names = stepNames(aliases.get(type) ?? type);
    const given = names.find(name => GIVEN_STEP.test(name));
    const first = names[0];
    if (!given || !first || given === first) continue;
    const line = lineOf(source, match.index ?? 0);
    if (
      OPT_OUT.test(lines[line - 1] ?? '') ||
      OPT_OUT.test(lines[line - 2] ?? '')
    )
      continue;
    const push = (rule: string) =>
      findings.push({
        path,
        kind: 'step',
        rule,
        value: `${match[1]}: ${first} > ${given}`,
        line,
      });
    const back = new RegExp(
      `\\b${match[2]}\\(\\s*(?:\\{[^}]*?\\w+:\\s*)?'${first}'`
    );
    if (!back.test(source)) push('no-way-back');
    if (!KEPT_ACROSS_RELOAD.test(source)) push('lost-on-reload');
  }
  return findings;
}

const RETURN_URL =
  /\b(?:refresh|return|success|cancel)_url:\s*[`'"](?:\$\{[^}]*\})?(\/api\/[\w/-]+)/g;

/**
 * An outside page sends the browser back with a plain visit. An API route
 * that answers no GET is a dead end there.
 */
export function scanReturnUrls(
  path: string,
  source: string,
  readRoute: (apiPath: string) => string | null
): DeadEndFinding[] {
  const findings: DeadEndFinding[] = [];
  for (const match of source.matchAll(RETURN_URL)) {
    const target = match[1] ?? '';
    const route = readRoute(target);
    if (route && /export\s+(?:async\s+function|const)\s+GET\b/.test(route))
      continue;
    findings.push({
      path,
      kind: 'step',
      rule: 'return-url-not-a-page',
      value: target,
      line: lineOf(source, match.index ?? 0),
    });
  }
  return findings;
}
