import { APP_ROUTES } from '@/constants/routes';

export function buildSmartLinkReportHref(reportTarget?: string | null): string {
  const base = `${APP_ROUTES.REPORT}?type=smart_link`;
  const target = reportTarget?.trim();
  return target ? `${base}&target=${encodeURIComponent(target)}` : base;
}
