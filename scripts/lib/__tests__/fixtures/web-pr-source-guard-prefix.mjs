/** PR-wide web guards (feature-map only on agent-context web roots). */
export function webPrPrefixGuardIds(path) {
  if (!path.startsWith('apps/web/')) return [];
  return ['feature-map', 'launch-core-flag-ratchet', 'release-flags'].filter(
    id =>
      id !== 'feature-map' ||
      /^(?:apps\/web\/(?:app|components|lib|tests)\/)/u.test(path)
  );
}
