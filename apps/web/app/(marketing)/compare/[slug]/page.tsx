import { ComparisonPageContent } from '@/components/organisms/ComparisonPageContent';
import { BASE_URL } from '@/constants/app';
import { getComparison, getComparisonSlugs } from '@/content/comparisons';
import { blogTrail, comparisonSeo } from '@/data/marketing/routeSeo';
import { buildBreadcrumbSchema, buildFaqSchema } from '@/lib/constants/schemas';
import { editorialEntryRoute } from '../../editorial-entry-route';

export const revalidate = false;

const route = editorialEntryRoute({
  slugs: getComparisonSlugs,
  find: getComparison,
  seo: comparisonSeo,
  schemas: data => [
    buildFaqSchema(data.faq),
    buildBreadcrumbSchema(
      blogTrail(data.title, `${BASE_URL}/compare/${data.slug}`)
    ),
  ],
});

export const generateStaticParams = route.generateStaticParams;
export const generateMetadata = route.generateMetadata;

export default route.page(data => <ComparisonPageContent data={data} />);
