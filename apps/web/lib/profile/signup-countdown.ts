// @coverage-via apps/web/tests/unit/routing/profile-publication-edge.test.ts
// The edge and the renderer must agree on every path which can contain
// a leased countdown. Matching a path never grants access by itself.
export function isSignupCountdown(handle: string, slug: string): boolean {
  return /^gpcount[a-f0-9]{16}$/i.test(handle) && /^[a-z0-9-]+$/i.test(slug);
}
