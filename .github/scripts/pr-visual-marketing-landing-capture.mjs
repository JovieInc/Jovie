const BOOK_LANDING_CAPTURE_FILE =
  /^apps\/web\/(?:components\/features\/book\/|lib\/book-discovery\/landing\.ts$|app\/demo\/book-landing\/|app\/app\/book-preview\/)/;
export const PAY_LANDING_CAPTURE_FILE =
  /^apps\/web\/(?:components\/features\/pay\/PayLanding\.tsx|app\/\(marketing\)\/pay\/)/;

export function marketingLandingCaptureRoute(file) {
  if (BOOK_LANDING_CAPTURE_FILE.test(file)) return '/demo/book-landing';
  if (file === 'apps/web/app/(marketing)/support/SupportContent.tsx')
    return '/support';
  if (
    file === 'apps/web/app/(marketing)/about/page.tsx' ||
    file === 'apps/web/components/organisms/AboutPageContent.stories.tsx'
  )
    return '/about';
  if (PAY_LANDING_CAPTURE_FILE.test(file)) return '/pay';
  return null;
}
