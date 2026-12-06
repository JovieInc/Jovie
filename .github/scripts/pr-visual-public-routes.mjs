/**
 * Public pages captured at their own route when their source changes. Each
 * entry is [file pattern, routes]; a file may paint more than one page.
 * @type {ReadonlyArray<readonly [RegExp, readonly string[]]>}
 */
const PUBLIC_ROUTE_FILES = [
  [
    /^apps\/web\/(?:components\/features\/book\/|lib\/book-discovery\/landing\.ts$|app\/demo\/book-landing\/|app\/app\/book-preview\/)/,
    ['/demo/book-landing'],
  ],
  // The /pay landing and its code-built hero device.
  [/^apps\/web\/components\/features\/pay\//, ['/pay']],
  [/^apps\/web\/app\/\(marketing\)\/pay\//, ['/pay']],
  [/^apps\/web\/app\/\(marketing\)\/smart-links\//, ['/smart-links']],
  // MarketingDevice frames the live product UI on both heroes.
  [
    /^apps\/web\/components\/marketing\/device\/MarketingDevice\./,
    ['/pay', '/smart-links'],
  ],
];

/**
 * Routes a changed public-page file paints, or [] when none is declared.
 * @param {string} file
 * @returns {string[]}
 */
export function publicRouteCaptures(file) {
  return PUBLIC_ROUTE_FILES.flatMap(([pattern, routes]) =>
    pattern.test(file) ? routes : []
  );
}
