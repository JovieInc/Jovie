/**
 * Single predicate for the Vercel Toolbar, shared by the Next config plugin
 * (apps/web/next.config.js) and the CSP builder. The toolbar's runtime uses
 * eval() and loads an iframe from vercel.live, so the CSP may relax
 * script-src / frame-src only where the plugin is actually enabled.
 *
 * Enabled only on Vercel preview deployments, or when explicitly opted in
 * locally with NEXT_ENABLE_TOOLBAR=1. Production never gets the relaxation
 * unless that opt-in is set.
 */
export function isVercelToolbarEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.VERCEL_ENV === 'preview' || env.NEXT_ENABLE_TOOLBAR === '1';
}
