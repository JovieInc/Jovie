const PRODUCTION_HOSTS = new Set(['jov.ie', 'www.jov.ie']);

/**
 * Whether a fan or funnel event may be counted. On Vercel only the production
 * site counts: staging and previews share its event tables, and post-deploy
 * checks open the production build at its own vercel.app address (JOV-16049).
 *
 * The hosts are written out because staging sets NEXT_PUBLIC_PROFILE_HOSTNAME
 * to its own hostname. Runs outside Vercel (local, CI) keep counting.
 */
export function isCountedOrigin(request: {
  readonly headers: { get(name: string): string | null };
  readonly url: string;
}): boolean {
  if (process.env.VERCEL !== '1') return true;
  const host = request.headers.get('host') ?? new URL(request.url).host;
  return PRODUCTION_HOSTS.has(host.toLowerCase().replace(/:\d+$/, ''));
}
