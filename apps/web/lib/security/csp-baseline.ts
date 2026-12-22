/**
 * CSP directives that need no nonce and are identical on every response.
 *
 * Kept in their own module so both the nonce policy
 * (`content-security-policy.ts`) and the non-nonce fallback in
 * `buildFinalResponse` compose from one copy, and so tests that stub the
 * nonce builder do not have to stub this constant.
 */
export const CSP_BASELINE_DIRECTIVES = {
  baseUri: "base-uri 'self'",
  objectSrc: "object-src 'none'",
  frameAncestors: "frame-ancestors 'none'",
} as const;

/**
 * Baseline CSP for responses that receive no nonce policy.
 *
 * `buildFinalResponse` sets the nonce policy only on `needsNonce` paths
 * (app shell, auth, billing, onboarding, finish, hud, API). Public profiles,
 * marketing pages and smart links render user-controlled content and had no
 * CSP at all. These three directives repeat identically inside the nonce
 * policy, so applying them to every response is safe.
 */
export const BASELINE_CONTENT_SECURITY_POLICY = [
  CSP_BASELINE_DIRECTIVES.baseUri,
  CSP_BASELINE_DIRECTIVES.objectSrc,
  CSP_BASELINE_DIRECTIVES.frameAncestors,
].join('; ');
