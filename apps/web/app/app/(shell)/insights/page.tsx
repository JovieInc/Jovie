import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { SearchParams } from 'nuqs/server';
import { APP_ROUTES } from '@/constants/routes';

// Canvas receipt: InsightsPanelView stays the certified body for demo/showcase.
export { InsightsPanelView } from '@/components/features/dashboard/insights/InsightsPanel';

export const runtime = 'nodejs';

export const metadata: Metadata = {
  title: 'Insights',
};

/**
 * Standalone insights retired into the Contacts workspace (JOV-16976).
 * Preserve historic links and query strings on the insights tab.
 */
export function buildContactsInsightsRedirectPath(
  searchParams: SearchParams
): string {
  const params = new URLSearchParams([['tab', 'insights']]);

  for (const [key, value] of Object.entries(searchParams)) {
    if (key === 'tab' || value === undefined) continue;
    for (const entry of Array.isArray(value) ? value : [value]) {
      params.append(key, entry);
    }
  }

  return `${APP_ROUTES.CONTACTS}?${params.toString()}`;
}

export default async function InsightsPage({
  searchParams = Promise.resolve({}),
}: Readonly<{
  searchParams?: Promise<SearchParams>;
}>) {
  redirect(buildContactsInsightsRedirectPath(await searchParams));
}
