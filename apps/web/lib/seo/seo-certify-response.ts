import { APP_ROUTES } from '@/constants/routes';
import type { SeoCheck, SeoPageCertification } from './page-certification';
import type { SeoSweepPage } from './seo-certify-sweep';

export function responseCertification(
  url: string,
  check: SeoCheck
): SeoPageCertification {
  return {
    url,
    pathname: new URL(url).pathname,
    surface: 'marketing',
    passed: check.status === 'passed',
    checks: [check],
  };
}

export function missingSourceCheck(page: SeoSweepPage): SeoCheck {
  return {
    dimension: 'technical',
    id: 'html-source',
    status: 'failed',
    summary: `no rendered HTML at ${page.source}`,
    remediation:
      'Prerender the route (generateStaticParams / static metadata) or sweep a running server with --base-url.',
  };
}

export function engineeringRedirectCheck(
  page: SeoSweepPage,
  siteOrigin: string
): SeoCheck | null {
  if (
    page.target.pathname !== APP_ROUTES.ENGINEERING ||
    !page.target.requiresNoindex
  ) {
    return null;
  }
  const destination = APP_ROUTES.CHANGELOG;
  const origin = URL.canParse(page.source) ? page.source : siteOrigin;
  const passed =
    page.status === 307 &&
    (page.location === destination ||
      page.location === new URL(destination, origin).href);
  return {
    dimension: 'technical',
    id: 'temporary-redirect',
    status: passed ? 'passed' : 'failed',
    summary: `Expected 307 to ${destination}, got ${page.status} to ${page.location ?? '(missing)'}`,
  };
}
