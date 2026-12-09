import { PageSpecSections } from '@/components/marketing/page-spec/PageSpecSections';
import { loadMarketingPageSpec } from '@/lib/marketing/loadMarketingPageSpec';

interface MarketingAssemblerPageProps {
  /** `page-spec/<recordKey>` content record slug. */
  readonly recordKey: string;
}

/**
 * Canonical page-spec assembler: shell/chrome come from route layouts;
 * sections and copy come from the published `page-spec` record (or seed default).
 */
export async function MarketingAssemblerPage({
  recordKey,
}: Readonly<MarketingAssemblerPageProps>) {
  const spec = await loadMarketingPageSpec(recordKey);
  return <PageSpecSections sections={spec.sections} />;
}
