import 'server-only';
import { PAGE_SPEC_KIND, type PageSpec } from '@/lib/content-records/page-spec';
import { getLiveContent } from '@/lib/content-records/store.server';

/** Published page-spec for `recordKey`, or the seeded default from the registry. */
export async function loadMarketingPageSpec(
  recordKey: string
): Promise<PageSpec> {
  const live = await getLiveContent(PAGE_SPEC_KIND, recordKey);
  return live.data;
}
