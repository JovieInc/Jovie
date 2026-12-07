export function isSha256SignatureHeader(
  header: string | null,
  secret: string
): header is string {
  return secret.length > 0 && /^sha256=[0-9a-f]{64}$/.test(header ?? '');
}
