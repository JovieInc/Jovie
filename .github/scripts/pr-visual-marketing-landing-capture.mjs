const BOOK_LANDING_CAPTURE_FILE =
  /^apps\/web\/(?:components\/features\/book\/|lib\/book-discovery\/landing\.ts$|app\/demo\/book-landing\/|app\/app\/book-preview\/)/;
export const PAY_LANDING_CAPTURE_FILE =
  /^apps\/web\/(?:components\/features\/pay\/PayLanding\.tsx|app\/\(marketing\)\/pay\/)/;
const COMMAND_PALETTE_LANDING_CAPTURE_FILE =
  /^apps\/web\/(?:lib\/marketing\/CommandPaletteSurface\.tsx|app\/\(marketing\)\/product\/command-palette\/(?:CommandPaletteLanding|page)\.tsx)$/;

export function marketingLandingCaptureRoute(file) {
  if (BOOK_LANDING_CAPTURE_FILE.test(file)) return '/demo/book-landing';
  if (PAY_LANDING_CAPTURE_FILE.test(file)) return '/pay';
  if (COMMAND_PALETTE_LANDING_CAPTURE_FILE.test(file))
    return '/product/command-palette';
  return null;
}
