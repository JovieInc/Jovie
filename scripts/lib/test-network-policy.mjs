import allowlist from '../../config/test-network-allowlist.json' with {
  type: 'json',
};

export function reservedHost(host) {
  const name = host.toLowerCase().replace(/\.$/u, '');
  return (
    /^(?:localhost|127(?:\.\d{1,3}){3}|\[?::1\]?|0\.0\.0\.0|example\.(?:com|org|net))$/u.test(
      name
    ) ||
    /\.(?:localhost|test|invalid|example\.com|example\.org|example\.net)$/u.test(
      name
    )
  );
}

export function hostAllowed(host, tier = 'T0', liveIn = 'never') {
  if (reservedHost(host)) return true;
  // PR/MQ T0 and T1 never authorize an external transport, including Stripe.
  if (tier !== 'T2' || liveIn === 'never') return false;
  return allowlist.providers.some(
    provider =>
      provider.tier === tier &&
      provider.liveIn === liveIn &&
      provider.hosts.some(pattern =>
        pattern.startsWith('*.')
          ? host.endsWith(pattern.slice(1))
          : host === pattern
      )
  );
}

export function networkError(host, file) {
  return new Error(
    `test-network-deny: ${file}: blocked host ${host}. Mock the transport (vi.mock/vi.stubGlobal/MSW or page.route); live tests belong in *.live.test.ts / *.live.spec.ts with a T2 row in config/test-network-allowlist.json.`
  );
}
