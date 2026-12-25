/** A release credential is for the artist's Copy action only. */
export function withoutReleaseKey(value: string) {
  if (!value.includes('?') || !/^https?:\/\//i.test(value)) return value;
  try {
    const url = new URL(value);
    if (!url.searchParams.has('key')) return value;
    url.searchParams.delete('key');
    return url.href;
  } catch {
    return value;
  }
}
