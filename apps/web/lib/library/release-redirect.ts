/** Only forward access and attribution within the canonical site. */
export function releaseRedirect(
  path: string,
  params: URLSearchParams,
  key?: string
) {
  const query = new URLSearchParams();
  for (const [name, value] of params) {
    if (name.startsWith('utm_') || name === 'dsp') query.append(name, value);
  }
  if (key) query.set('key', key);
  return query.size ? path + '?' + query.toString() : path;
}
