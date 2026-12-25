import { redirect } from 'next/navigation';
import type { SearchParams } from 'nuqs/server';
import { buildAudienceContactsRedirectPath } from '../../audience/page';

export default async function LegacyDashboardAudiencePage({
  searchParams,
}: Readonly<{ searchParams: Promise<SearchParams> }>) {
  redirect(buildAudienceContactsRedirectPath(await searchParams));
}
