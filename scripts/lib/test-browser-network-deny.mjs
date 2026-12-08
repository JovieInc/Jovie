import { hostAllowed, networkError } from './test-network-policy.mjs';

/**
 * @typedef {{request: () => {url: () => string}, fallback: () => void | Promise<void>, abort: (reason: string) => void | Promise<void>}} DenyRoute
 * @typedef {{route: (pattern: string, handler: (route: DenyRoute) => Promise<void>) => Promise<unknown>}} DenyContext
 */
/** @param {DenyContext} context @param {string} file @param {(error: Error) => void} [onBlocked] */
export async function installBrowserNetworkDeny(
  context,
  file,
  onBlocked = () => {}
) {
  await context.route('**/*', async route => {
    const host = new URL(route.request().url()).hostname;
    if (hostAllowed(host, 'T1')) return route.fallback();
    const error = networkError(host, file);
    onBlocked(error);
    console.error(error.message);
    return route.abort('blockedbyclient');
  });
}

/** @type {WeakMap<object, Error[]>} */
const blockedRequests = new WeakMap();
export const browserNetworkCommands = {
  /** @param {{context: DenyContext, testPath?: string}} scope */
  async installNetworkDeny({ context, testPath }) {
    const errors = [];
    blockedRequests.set(context, errors);
    await installBrowserNetworkDeny(
      context,
      testPath ?? 'browser Vitest',
      error => errors.push(error)
    );
  },
  /** @param {{context: object}} scope */
  async assertNoBlockedNetworkRequests({ context }) {
    const errors = blockedRequests.get(context)?.splice(0) ?? [];
    if (errors.length)
      throw new AggregateError(
        errors,
        errors.map(error => error.message).join('\n')
      );
  },
};
