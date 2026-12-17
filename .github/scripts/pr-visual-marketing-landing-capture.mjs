const BLOG_ARTICLE_CAPTURE_FILES = new Set([
  'apps/web/app/(marketing)/blog/[slug]/loading.tsx',
  'apps/web/app/(marketing)/blog/components/BlogArticleFrame.tsx',
  'apps/web/components/organisms/BlogPostPage.tsx',
]);
const BOOK_LANDING_CAPTURE_FILE =
  /^apps\/web\/(?:components\/features\/book\/|lib\/book-discovery\/landing\.ts$|app\/demo\/book-landing\/|app\/app\/book-preview\/)/;
export const PAY_LANDING_CAPTURE_FILE =
  /^apps\/web\/(?:components\/features\/pay\/PayLanding\.tsx|app\/\(marketing\)\/pay\/)/;
const COMMAND_PALETTE_LANDING_CAPTURE_FILE =
  /^apps\/web\/(?:lib\/marketing\/CommandPaletteSurface\.tsx|app\/\(marketing\)\/product\/command-palette\/(?:CommandPaletteLanding|page)\.tsx)$/;
// /pricing is a public marketing route: its comparison component, its page and
// the stylesheet that draws it all belong to that capture, not the homepage.
const PRICING_CAPTURE_FILE =
  /^apps\/web\/(?:components\/features\/pricing\/|components\/marketing\/artist-profile\/ArtistProfileLandingPage\.css$|app\/\(marketing\)\/pricing\/)/;
const PRICING_CAPTURE_ROUTE = '/pricing';

export function marketingLandingCaptureRoute(file) {
  if (BLOG_ARTICLE_CAPTURE_FILES.has(file)) return BLOG_ARTICLE_CAPTURE_ROUTE;
  if (BOOK_LANDING_CAPTURE_FILE.test(file)) return '/demo/book-landing';
  if (file === 'apps/web/app/(marketing)/support/SupportContent.tsx')
    return '/support';
  if (
    file === 'apps/web/app/(marketing)/about/page.tsx' ||
    file === 'apps/web/components/organisms/AboutPageContent.stories.tsx'
  )
    return '/about';
  if (PAY_LANDING_CAPTURE_FILE.test(file)) return '/pay';
  if (COMMAND_PALETTE_LANDING_CAPTURE_FILE.test(file))
    return '/product/command-palette';
  if (PRICING_CAPTURE_FILE.test(file)) return PRICING_CAPTURE_ROUTE;
  return null;
}

import { BLOG_ARTICLE_CAPTURE_ROUTE } from './pr-visual-blog-article-capture.mjs';
