export function sanitizeExtensionPageUrl(value: string): URL | null {
  if (!/^https?:\/\/[^/?#\\]/i.test(value) || /[\s\\]/.test(value)) {
    return null;
  }

  const url = URL.parse(value);
  if (!url) return null;

  url.username = '';
  url.password = '';
  url.search = '';
  url.hash = '';
  return url;
}
