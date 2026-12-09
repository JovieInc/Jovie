import { HERO_HEADLINE_WORDS } from './landing.ts';
import { lintCopy } from './lint.ts';

const HEADING_LINES = { hero: 2, h2: 2, h3: 3, eyebrow: 1 } as const;
type Heading = keyof typeof HEADING_LINES;

export interface CopywritingCase {
  id: string;
  before: string;
  after: string;
  heading?: Heading;
  detect?: string;
  source?: { commit: string; path: string };
}

function scoreCopy(text: string, heading?: Heading) {
  const wordCount = text.trim().split(/\s+/u).filter(Boolean).length;
  const { findings } = lintCopy(text, {
    register: 'jovie-marketing',
    headline: heading !== undefined,
  });
  const rules = new Set(findings.map(finding => finding.rule));
  if (/\bjovie\b/giu.test(text.replaceAll(/\bJovie\b/gu, ''))) {
    rules.add('brand-casing');
  }
  if (heading === 'hero' && wordCount > HERO_HEADLINE_WORDS) {
    rules.add('hero-word-budget');
  }
  // Only explicit breaks are observable here. Actual wrapping needs a browser.
  if (heading && text.trim().split(/\r?\n/u).length > HEADING_LINES[heading]) {
    rules.add('heading-line-budget');
  }
  return { wordCount, ruleFindings: [...rules].sort() };
}

/** Record word count as a concision proxy alongside the independent rule findings. */
export function scoreCopywritingCases(cases: readonly CopywritingCase[]) {
  return cases.map(({ id, before, after, heading }) => ({
    id,
    before: scoreCopy(before, heading),
    after: scoreCopy(after, heading),
  }));
}
