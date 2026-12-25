import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ConnectorCard } from '@/components/features/connectors/ConnectorCard';
import {
  getConnectorDefinitions,
  getOAuthScopesForBundle,
} from '@/lib/connectors/registry';
import {
  advertisedConnectorFailures,
  asCanonicalProviderUrl,
  creatorProfileIdFrom,
  judgeAuthorizeRedirect,
  judgeProviderResponse,
  settingsCardFailures,
} from './connector-outcome-probe';

const ORIGIN = 'https://jovie-abc123-jovie.vercel.app';
const CANONICAL = 'https://jov.ie';
const SETUP_UNAVAILABLE =
  'Connection setup is unavailable. This connector cannot be connected yet.';

function settingsHtml(
  available: (id: string) => boolean,
  status: 'connected' | 'needs_reauth' | 'not_connected' = 'not_connected'
): string {
  // Real ConnectorCard server markup, so the probe cannot drift from the page.
  return getConnectorDefinitions()
    .map(definition =>
      renderToString(
        createElement(ConnectorCard, {
          provider: definition.id,
          status,
          available: available(definition.id),
          unavailableReason: available(definition.id)
            ? undefined
            : SETUP_UNAVAILABLE,
          onConnect: () => undefined,
          onDisconnect: () => undefined,
        })
      )
    )
    .join('');
}

function providerRedirect(bundle: 'google' | 'spotify', overrides = {}) {
  const base =
    bundle === 'google'
      ? 'https://accounts.google.com/o/oauth2/v2/auth'
      : 'https://accounts.spotify.com/authorize';
  const params = new URLSearchParams({
    client_id: 'fixture-client',
    redirect_uri: `${ORIGIN}/api/connectors/${bundle}/callback`,
    scope: getOAuthScopesForBundle(bundle).join(' '),
    state: 'signed.state',
    ...overrides,
  });
  return `${base}?${params.toString()}`;
}

describe('connector outcome probe', () => {
  it('requires each advertised connector to offer an action on Settings', () => {
    const html = settingsHtml(id => id === 'spotify');
    const failures = advertisedConnectorFailures(html).filter(r => !r.ok);
    expect(failures.map(r => r.provider).sort()).toEqual([
      'gmail',
      'google_calendar',
      'youtube',
    ]);
  });

  it.each(['connected', 'needs_reauth'] as const)(
    'recognizes the management action for a %s account',
    status => {
      const html = settingsHtml(() => true, status);
      expect(advertisedConnectorFailures(html).every(r => r.ok)).toBe(true);
    }
  );

  it('requires streamed cards to replace their fallback and rejects hidden actions', () => {
    const cards = settingsHtml(() => true);
    const segment =
      '<!--$?--><template id="B:0"></template>Loading<!--/$-->' +
      `<div hidden id="S:0">${cards}</div>`;
    const resolved = segment + '<script>$RC("B:0","S:0")</script>';
    expect(advertisedConnectorFailures(segment).every(r => !r.ok)).toBe(true);
    expect(advertisedConnectorFailures(resolved).every(r => r.ok)).toBe(true);
    expect(
      advertisedConnectorFailures(
        resolved.replaceAll('<button ', '<button hidden ')
      ).every(r => !r.ok)
    ).toBe(true);
  });

  it('rejects missing and disabled actions even with healthy card copy', () => {
    const html = settingsHtml(() => true);
    for (const broken of [
      html.replaceAll('<button ', '<button disabled '),
      html.replaceAll(/<button\b[^>]*>.*?<\/button>/gs, ''),
    ]) {
      expect(settingsCardFailures(broken).every(r => r.ok)).toBe(true);
      expect(advertisedConnectorFailures(broken).every(r => !r.ok)).toBe(true);
    }
  });

  it('fails a Settings card that shows setup-unavailable copy and passes connectable cards', () => {
    const html = settingsHtml(id => id === 'spotify');
    const results = settingsCardFailures(html);
    expect(
      results
        .filter(r => !r.ok)
        .map(r => r.provider)
        .sort()
    ).toEqual(['gmail', 'google_calendar', 'youtube']);
    expect(results.find(r => r.provider === 'gmail')?.detail).toContain(
      'Connection setup is unavailable'
    );
    expect(
      settingsCardFailures(settingsHtml(() => true)).every(r => r.ok)
    ).toBe(true);
  });

  it('fails when Settings renders its page error instead of cards', () => {
    const [result] = settingsCardFailures(
      '<p>Unable to load your account connections. Please refresh the page.</p>'
    );
    expect(result?.ok).toBe(false);
  });

  it('reads the selected identity from the serialized client props', () => {
    const id = '3f2b6c1e-8d4a-4b7f-9c2e-1a5d6e7f8a9b';
    expect(creatorProfileIdFrom(`\\"creatorProfileId\\":\\"${id}\\"`)).toBe(id);
    expect(creatorProfileIdFrom('"creatorProfileId":null')).toBeNull();
  });

  it('judges the authorize hop: provider, client_id, callback, scopes', () => {
    const judge = (location: string | null, status = 302) =>
      judgeAuthorizeRedirect({
        bundle: 'google',
        status,
        location,
        origin: ORIGIN,
        canonicalOrigin: CANONICAL,
      });
    expect(judge(providerRedirect('google')).ok).toBe(true);
    expect(
      judge(providerRedirect('google', { client_id: '' })).detail
    ).toContain('client_id empty');
    expect(
      judge(
        providerRedirect('google', {
          redirect_uri:
            'https://elsewhere.example/api/connectors/google/callback',
        })
      ).ok
    ).toBe(false);
    expect(
      judge(`${ORIGIN}/app/settings/connectors?error=google_not_configured`)
        .detail
    ).toBe('authorize sent the user back with error=google_not_configured');
    expect(judge(null, 500).ok).toBe(false);
  });

  it('probes the provider with the callback real users on the canonical origin send', () => {
    const url = asCanonicalProviderUrl(
      new URL(providerRedirect('spotify')),
      'spotify',
      CANONICAL
    );
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://jov.ie/api/connectors/spotify/callback'
    );
  });

  it('fails provider error pages and passes a hand-off to provider sign-in', () => {
    const authError = Buffer.from(
      '\ninvalid_client\u0012\u001fThe OAuth client was not found.'
    ).toString('base64');
    const google = judgeProviderResponse({
      status: 302,
      location: `https://accounts.google.com/signin/oauth/error?authError=${encodeURIComponent(authError)}`,
      body: '',
    });
    expect(google.ok).toBe(false);
    expect(google.detail).toContain('invalid_client');
    expect(
      judgeProviderResponse({
        status: 400,
        location: null,
        body: 'INVALID_CLIENT: Invalid redirect URI',
      }).ok
    ).toBe(false);
    expect(
      judgeProviderResponse({
        status: 302,
        location: 'https://accounts.spotify.com/login?continue=x',
        body: '',
      }).ok
    ).toBe(true);
  });
});
