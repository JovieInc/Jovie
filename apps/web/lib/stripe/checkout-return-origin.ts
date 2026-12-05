interface CheckoutOriginEnvironment {
  readonly VERCEL_ENV?: string;
  readonly VERCEL_URL?: string;
  readonly STRIPE_SECRET_KEY?: string;
}

/**
 * TEST payments made on an immutable Preview return to that exact deployment.
 * Match Vercel's own runtime host exactly, as Better Auth's trusted origins do;
 * never trust forwarded headers, arbitrary *.vercel.app hosts, or a client URL.
 * Production and live-money Checkout retain the configured canonical origin.
 */
export function checkoutReturnOrigin(
  requestUrl: string,
  canonicalOrigin: string,
  environment: CheckoutOriginEnvironment
): string {
  if (
    environment.VERCEL_ENV !== 'preview' ||
    !environment.STRIPE_SECRET_KEY?.startsWith('sk_test_') ||
    !environment.VERCEL_URL
  )
    return canonicalOrigin;
  try {
    const request = new URL(requestUrl);
    const deployment = new URL(`https://${environment.VERCEL_URL}`);
    if (
      deployment.username ||
      deployment.password ||
      deployment.port ||
      deployment.pathname !== '/' ||
      deployment.search ||
      deployment.hash ||
      !/^[a-z0-9-]+\.vercel\.app$/.test(deployment.hostname)
    )
      return canonicalOrigin;
    if (
      request.protocol === 'https:' &&
      !request.username &&
      !request.password &&
      !request.port &&
      request.origin === deployment.origin
    )
      return deployment.origin;
  } catch {
    // Invalid URLs never become payment return destinations.
  }
  return canonicalOrigin;
}
