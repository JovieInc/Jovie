import type { Metadata } from 'next';
import Link from 'next/link';
import type { SearchParams } from 'nuqs/server';
import { Suspense } from 'react';
import { CanonicalLifecycleFunnel } from '@/components/features/admin/contacts-table/CanonicalLifecycleFunnel';
import { GrowthBoard } from '@/components/features/admin/growth-board/GrowthBoard';
import { FounderFunnelDrilldown } from '@/components/features/admin/hud/FounderFunnelDrilldown';
import { AdminPage } from '@/components/features/admin/layout/AdminPage';
import { GoldenPathFunnelPanel } from '@/components/features/admin/leads/GoldenPathFunnelPanel';
import { GtmCollapsibles } from '@/components/features/admin/leads/GtmCollapsibles';
import {
  GtmFunnel,
  GtmFunnelSkeleton,
} from '@/components/features/admin/leads/GtmFunnel';
import { getLeadFunnelCounts } from '@/components/features/admin/leads/LeadPipelineKpis';
import { LeadTable } from '@/components/features/admin/leads/LeadTable';
import { PmfMetricsPanel } from '@/components/features/admin/leads/PmfMetricsPanel';
import { ContentSurfaceCard } from '@/components/molecules/ContentSurfaceCard';
import { buildAdminGrowthHref } from '@/constants/admin-navigation';
import {
  getArtistOfferFunnelReport,
  getOfferLeaderboard,
} from '@/lib/acquisition/artist-offer-funnel.server';
import { getCanonicalContactMetrics } from '@/lib/admin/contacts';
import {
  getFounderFunnelData,
  getFounderFunnelStageRows,
  isFounderFunnelDrilldownStage,
} from '@/lib/admin/founder-funnel';
import { requireCurrentAdminPageAccess } from '@/lib/admin/page-access';
import { getPmfMetrics } from '@/lib/admin/pmf-metrics';
import { loadCompanyGrowthBoard } from '@/lib/growth/company-board.server';
import { adminGrowthSearchParams } from '@/lib/nuqs';
import { GrowthFounderFunnel } from './GrowthFounderFunnel';
import { OfferLeaderboard } from './OfferLeaderboard';

interface AdminGrowthPageProps {
  readonly searchParams: Promise<SearchParams>;
}

export const metadata: Metadata = {
  title: 'Admin Growth',
  description: 'Acquisition funnel, referral, outreach, and conversion.',
};

export const runtime = 'nodejs';

export default async function AdminGrowthPage({
  searchParams,
}: Readonly<AdminGrowthPageProps>) {
  await requireCurrentAdminPageAccess();

  const rawParams = await searchParams;
  if (Object.keys(rawParams).length === 0) {
    return (
      <AdminPage
        title='Growth'
        testId='admin-growth-page'
        viewTestId='admin-growth-view-board'
      >
        <Link
          className='inline-flex text-app text-secondary-token hover:text-primary-token'
          href={buildAdminGrowthHref('leads')}
        >
          Acquisition funnel
        </Link>
        <Suspense fallback={<GrowthBoard />}>
          <CompanyGrowthBoard />
        </Suspense>
      </AdminPage>
    );
  }

  const params = await adminGrowthSearchParams.parse(rawParams);
  const urlParams = new URLSearchParams();
  for (const [key, value] of Object.entries(rawParams)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      urlParams.append(key, item);
    }
  }
  urlParams.set('funnelRange', params.funnelRange);
  const urlSearchParams = urlParams.toString();
  const drilldownStage = isFounderFunnelDrilldownStage(params.funnelStage)
    ? params.funnelStage
    : null;
  const [counts, funnel, lifecycleMetrics, drilldown, goldenPath, pmf, offers] =
    await Promise.all([
      getLeadFunnelCounts(),
      getFounderFunnelData(params.funnelRange),
      getCanonicalContactMetrics(),
      drilldownStage
        ? getFounderFunnelStageRows(drilldownStage, params.funnelRange)
        : Promise.resolve(null),
      // A failed read renders an honest error state, never a fake zero.
      getArtistOfferFunnelReport()
        .then(report => report.goldenPath ?? null)
        .catch(() => null),
      getPmfMetrics(),
      getOfferLeaderboard().catch(() => null),
    ]);

  return (
    <AdminPage
      title='Growth'
      description='Customer reality from first observed touch through paid, with every measured aggregate linked to people.'
      testId='admin-growth-page'
      viewTestId='admin-growth-view-leads'
    >
      <GrowthFounderFunnel
        initialFunnel={funnel}
        urlSearchParams={urlSearchParams}
      />
      {drilldown ? (
        <FounderFunnelDrilldown
          result={drilldown}
          urlSearchParams={urlSearchParams}
        />
      ) : null}
      <GoldenPathFunnelPanel report={goldenPath} />
      <PmfMetricsPanel metrics={pmf} />
      <OfferLeaderboard offers={offers} />
      <CanonicalLifecycleFunnel metrics={lifecycleMetrics} />
      <ContentSurfaceCard surface='details'>
        <div className='p-3'>
          <h2 className='line-clamp-2 text-app font-semibold text-primary-token'>
            Lifecycle Coverage
          </h2>
          <p className='mt-1 text-app text-secondary-token'>
            Visited, qualified, retained, and expanded are not yet backed by a
            complete authoritative cohort series. Ovie leaves those stages
            unmeasured instead of inferring them from signups or subscriptions.
          </p>
        </div>
      </ContentSurfaceCard>
      <Suspense fallback={<GtmFunnelSkeleton />}>
        <GtmFunnel counts={counts} />
      </Suspense>
      <LeadTable
        funnelCounts={counts}
        initialSearch={params.q ?? ''}
        basePath={buildAdminGrowthHref('leads')}
      />
      <GtmCollapsibles initialOpen={params.view} />
    </AdminPage>
  );
}

async function CompanyGrowthBoard() {
  return <GrowthBoard rows={await loadCompanyGrowthBoard()} />;
}
