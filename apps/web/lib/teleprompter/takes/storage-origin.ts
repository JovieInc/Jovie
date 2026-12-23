/**
 * Where private takes are stored, as an origin the page security policy can
 * allow. Drops anything after the host, because the R2 dashboard shows the
 * endpoint with the bucket name on the end. Plain http is accepted for a local
 * stand-in only.
 */
export function takeStorageOrigin(endpoint: string | undefined): string | null {
  const value = endpoint?.trim();
  if (!value || !URL.canParse(value)) return null;
  const { protocol, hostname, origin } = new URL(value);
  if (protocol === 'https:') return origin;
  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
  return protocol === 'http:' && isLocal ? origin : null;
}
