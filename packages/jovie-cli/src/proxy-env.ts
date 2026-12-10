interface ProxyOutput {
  write(chunk: string): unknown;
}

/** True when an environment proxy variable is set for `fetch` to honor. */
export function hasProxyConfiguration(env: NodeJS.ProcessEnv): boolean {
  return ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy'].some(name =>
    Boolean(env[name])
  );
}

/**
 * Only the standalone process owns its global transport configuration. Node
 * applies NO_PROXY and keeps the configured TLS trust intact. Node 22 lacks
 * the API, so the CLI warns and connects directly instead of failing to load.
 */
export function applyProxyFromEnv(
  httpModule: { setGlobalProxyFromEnv?: () => void },
  env: NodeJS.ProcessEnv,
  stderr: ProxyOutput,
  nodeVersion = process.versions.node
): void {
  for (const raw of [
    env.http_proxy || env.HTTP_PROXY,
    env.https_proxy || env.HTTPS_PROXY,
  ]) {
    if (!raw) continue;
    const url = new URL(raw);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.pathname !== '/' ||
      url.search ||
      url.hash ||
      url.port === '0'
    )
      throw new Error('Expected an HTTP(S) proxy origin.');
    decodeURIComponent(url.username);
    decodeURIComponent(url.password);
  }
  if (httpModule.setGlobalProxyFromEnv) {
    httpModule.setGlobalProxyFromEnv();
    return;
  }
  // Node 22.21+ applies the proxy variables to fetch itself when
  // NODE_USE_ENV_PROXY=1, so the warning would be false there.
  if (env.NODE_USE_ENV_PROXY === '1') return;
  if (hasProxyConfiguration(env))
    stderr.write(
      `HTTP(S)_PROXY is set, but Node.js v${nodeVersion} does not apply it by default; connecting directly. Use Node.js 24+, or set NODE_USE_ENV_PROXY=1 on Node 22.21+.\n`
    );
}
