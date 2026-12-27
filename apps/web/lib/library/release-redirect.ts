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

export type AliasParams = Record<string, string | string[] | undefined>;

export function aliasAttribution(params?: AliasParams) {
  const result = new URLSearchParams();
  for (const [name, value] of Object.entries(params ?? {})) {
    if (!name.startsWith('utm_') && name !== 'dsp') continue;
    if (typeof value === 'string') result.append(name, value);
    else for (const entry of value ?? []) result.append(name, entry);
  }
  return result.toString();
}
