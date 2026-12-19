import { MarketingJsonLd } from '@/components/marketing/MarketingJsonLd';
import { ComparisonPageContent } from '@/components/organisms/ComparisonPageContent';
import { getComparison, getComparisonSlugs } from '@/content/comparisons';
import { comparisonSeo } from '@/data/marketing/routeSeo';
import {
  defineSlugMarketingRoute,
  type SlugMarketingRouteProps,
} from '@/data/marketing/slugRoute';
import { buildBreadcrumbSchema, buildFaqSchema } from '@/lib/constants/schemas';

const comparisonRoute = defineSlugMarketingRoute({
  basePath: '/compare',
  getEntry: getComparison,
  getSlugs: getComparisonSlugs,
  seo: comparisonSeo,
});

export const revalidate = false;

export const generateStaticParams = comparisonRoute.generateStaticParams;

export const generateMetadata = comparisonRoute.generateMetadata;

export default async function ComparePage(props: SlugMarketingRouteProps) {
  const data = await comparisonRoute.resolve(props);

  return (
    <>
      <MarketingJsonLd
        schemas={[
          buildFaqSchema(data.faq),
          buildBreadcrumbSchema(comparisonRoute.breadcrumbTrail(data)),
        ]}
      />

      <ComparisonPageContent data={data} />
    </>
  );
}
