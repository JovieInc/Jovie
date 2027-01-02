import type { SeoValidationIssue } from './ratchet';

export const COMPARE_TITLE_MAX_CHARS = 60;

export interface ComparePageSeoInput {
  readonly slug: string;
  readonly title: string;
  readonly claimIds: readonly string[];
  /** True when /compare hub lists this slug. */
  readonly linkedFromCompareHub: boolean;
  /** True when the marketing footer links /compare. */
  readonly linkedFromFooter: boolean;
  /** Every claim id resolves to a receipt with at least one HTTPS evidence URL. */
  readonly claimsHaveSources: boolean;
}

/**
 * SEO/AEO guardrail for /compare pages (JOV-18212): every compare page must
 * be reachable from the compare hub and the marketing footer, keep a unique
 * title under 60 characters, and cite publish-safe claim sources.
 */
export function validateComparePageSeo(
  pages: readonly ComparePageSeoInput[]
): SeoValidationIssue[] {
  const issues: SeoValidationIssue[] = [];
  const titles = new Map<string, string>();

  for (const page of pages) {
    const label = `/compare/${page.slug}`;
    const title = page.title.trim();

    if (!title) {
      issues.push({
        code: 'compare-missing-title',
        message: `${label}: title must be a non-empty string`,
        remediation: 'Set ComparisonData.title for this slug.',
      });
    } else if (title.length > COMPARE_TITLE_MAX_CHARS) {
      issues.push({
        code: 'compare-title-too-long',
        message: `${label}: title is ${title.length} characters (max ${COMPARE_TITLE_MAX_CHARS})`,
        remediation:
          'Shorten ComparisonData.title so the document title stays under 60 characters.',
      });
    }

    const priorSlug = titles.get(title.toLowerCase());
    if (priorSlug) {
      issues.push({
        code: 'compare-title-duplicate',
        message: `${label}: title collides with /compare/${priorSlug}`,
        remediation: 'Give each compare page a unique title.',
      });
    } else if (title) {
      titles.set(title.toLowerCase(), page.slug);
    }

    if (!page.linkedFromCompareHub) {
      issues.push({
        code: 'compare-orphan-hub',
        message: `${label}: not linked from /compare`,
        remediation:
          'Register the slug in content/comparisons so the compare hub ItemList and page-spec list include it.',
      });
    }

    if (!page.linkedFromFooter) {
      issues.push({
        code: 'compare-missing-footer-hub',
        message: `${label}: marketing footer must link /compare so compare pages are reachable`,
        remediation:
          'Add /compare to DEFAULT_SITE_CHROME footer links and keep it off CHROME_BLOCKED_PATHS.',
      });
    }

    if (page.claimIds.length === 0) {
      issues.push({
        code: 'compare-missing-claims',
        message: `${label}: must bind at least one published claim`,
        remediation: 'Add claimIds on the page and each feature/FAQ item.',
      });
    } else if (!page.claimsHaveSources) {
      issues.push({
        code: 'compare-claims-missing-sources',
        message: `${label}: every bound claim must cite HTTPS evidence`,
        remediation:
          'Extend content/published-claims.ts with a receipt and evidence URL for each claim id.',
      });
    }
  }

  return issues;
}
