import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectorCard } from '@/components/features/connectors/ConnectorCard';
import {
  getConnectorDefinitions,
  getOAuthScopesForBundle,
} from '@/lib/connectors/registry';
import { main, runProbe } from './connector-outcome-probe';

const ORIGIN = 'https://jovie-abc123-jovie.vercel.app';
const CANONICAL = 'https://jov.ie';
const PROFILE_ID = '3f2b6c1e-8d4a-4b7f-9c2e-1a5d6e7f8a9b';
const COOKIES = [
  {
    name: 'session',
    value: 'fixture',
    domain: 'jovie-abc123-jovie.vercel.app',
    path: '/',
  },
  { name: 'other', value: 'x', domain: 'elsewhere.example', path: '/' },
];

interface FakeProduction {
  readonly googleConfigured: boolean;
  readonly settingsStatus?: number;
  readonly profileId?: string | null;
}

function integrationsHtml(googleConfigured: boolean): string {
  return getConnectorDefinitions()
    .filter(d => googleConfigured || d.oauthBundle === 'spotify')
    .map(d => `<h2 id="integration-${d.id}">${d.label}</h2>`)
    .join('');
}

function settingsHtml(fake: FakeProduction): string {
  const cards = getConnectorDefinitions()
    .map(d => {
      const available = fake.googleConfigured || d.oauthBundle === 'spotify';
      const identityBlocked =
        d.accountScope === 'identity' && fake.profileId === null;
      const unavailableReason = identityBlocked
        ? 'Select an identity to connect this account.'
        : available
          ? undefined
          : 'Connection setup is unavailable. This connector cannot be connected yet.';
      return renderToString(
        createElement(ConnectorCard, {
          provider: d.id,
          status: 'not_connected',
          available: available && !identityBlocked,
          unavailableReason,
          onConnect: () => undefined,
        })
      );
    })
    .join('');
  const props =
    fake.profileId === null
      ? '\\"creatorProfileId\\":null'
      : `\\"creatorProfileId\\":\\"${fake.profileId ?? PROFILE_ID}\\"`;
  return `${cards}<script>self.__next_f.push([1,"${props}"])</script>`;
}

function providerLocation(bundle: string, configured: boolean, origin: string) {
  if (!configured) {
    return `${origin}/app/settings/connectors?error=${bundle}_not_configured`;
  }
  const base =
    bundle === 'spotify'
      ? 'https://accounts.spotify.com/authorize'
      : 'https://accounts.google.com/o/oauth2/v2/auth';
  const params = new URLSearchParams({
    client_id: 'fixture-client',
    redirect_uri: `${origin}/api/connectors/${bundle}/callback`,
    scope: getOAuthScopesForBundle(bundle as 'google').join(' '),
    state: 'signed.state',
  });
  return `${base}?${params.toString()}`;
}

function installFakeProduction(fake: FakeProduction) {
  const seen: Array<{ url: string; cookie: string | null }> = [];
  const fetchMock = vi.fn(async (input: URL | string, init?: RequestInit) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    seen.push({ url: url.toString(), cookie: headers.get('cookie') });
    const respond = (status: number, body = '', location?: string) =>
      new Response(body, {
        status,
        headers: location ? { location } : {},
      });
    if (url.pathname === '/integrations') {
      return respond(200, integrationsHtml(fake.googleConfigured));
    }
    if (url.pathname === '/app/settings/connectors') {
      return respond(fake.settingsStatus ?? 200, settingsHtml(fake));
    }
    const authorize = /^\/api\/connectors\/(\w+)\/authorize$/.exec(
      url.pathname
    );
    if (authorize?.[1]) {
      const bundle = authorize[1];
      const configured = fake.googleConfigured || bundle === 'spotify';
      return respond(302, '', providerLocation(bundle, configured, ORIGIN));
    }
    if (url.hostname === 'accounts.spotify.com') {
      return respond(302, '', 'https://accounts.spotify.com/login?continue=x');
    }
    if (url.hostname === 'accounts.google.com') {
      return respond(
        302,
        '',
        'https://accounts.google.com/v3/signin/identifier'
      );
    }
    return respond(404);
  });
  vi.stubGlobal('fetch', fetchMock);
  return seen;
}

describe('connector outcome probe against a fake production', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('reproduces 2026-11-28 production: only Spotify reaches its provider', async () => {
    installFakeProduction({ googleConfigured: false });
    const results = await runProbe({
      origin: ORIGIN,
      canonicalOrigin: CANONICAL,
      cookies: COOKIES,
    });
    const failingProviders = [
      ...new Set(results.filter(r => !r.ok).map(r => r.provider)),
    ].sort();
    expect(failingProviders).toEqual(['gmail', 'google_calendar', 'youtube']);
    expect(
      results.find(r => r.provider === 'gmail' && r.check === 'authorize')
        ?.detail
    ).toBe('authorize sent the user back with error=google_not_configured');
    expect(
      results.find(
        r => r.provider === 'spotify' && r.check === 'provider-accepts'
      )?.ok
    ).toBe(true);
  });

  it('passes every check when every provider is configured, sending cookies only to the deployment', async () => {
    const seen = installFakeProduction({ googleConfigured: true });
    const results = await runProbe({
      origin: ORIGIN,
      canonicalOrigin: CANONICAL,
      cookies: COOKIES,
    });
    expect(results.filter(r => !r.ok)).toEqual([]);
    const providerHits = seen.filter(s => !s.url.startsWith(ORIGIN));
    expect(providerHits.length).toBeGreaterThan(0);
    expect(providerHits.every(s => s.cookie === null)).toBe(true);
    expect(
      providerHits.every(s =>
        new URL(s.url).searchParams.get('redirect_uri')?.startsWith(CANONICAL)
      )
    ).toBe(true);
    const settingsHit = seen.find(s => s.url.includes('/app/settings/'));
    expect(settingsHit?.cookie).toBe('session=fixture');
  });

  it('fails identity connectors when Settings has no selected identity', async () => {
    installFakeProduction({ googleConfigured: true, profileId: null });
    const results = await runProbe({
      origin: ORIGIN,
      canonicalOrigin: CANONICAL,
      cookies: COOKIES,
    });
    expect(
      results.find(
        r => r.provider === 'youtube' && r.check === 'authorize' && !r.ok
      )?.detail
    ).toBe('Settings has no selected identity to connect with');
  });

  it('fails when the signed-in session cannot open Settings', async () => {
    installFakeProduction({ googleConfigured: true, settingsStatus: 307 });
    const results = await runProbe({
      origin: ORIGIN,
      canonicalOrigin: CANONICAL,
      cookies: COOKIES,
    });
    expect(results.at(-1)).toMatchObject({ ok: false, check: 'signed-in' });
  });

  it('main reads the storage state, writes the step summary and counts failures', async () => {
    installFakeProduction({ googleConfigured: false });
    const dir = mkdtempSync(join(tmpdir(), 'connector-probe-'));
    const state = join(dir, 'state.json');
    const summary = join(dir, 'summary.md');
    writeFileSync(state, JSON.stringify({ cookies: COOKIES, origins: [] }));
    writeFileSync(summary, '');
    vi.stubEnv('GITHUB_STEP_SUMMARY', summary);
    const failures = await main([
      '--origin',
      ORIGIN,
      '--canonical-origin',
      CANONICAL,
      '--storage-state',
      state,
    ]);
    expect(failures).toBeGreaterThan(0);
    const written = readFileSync(summary, 'utf8');
    expect(written).toContain('FAIL gmail advertised');
    expect(written).not.toContain('fixture-client');
    expect(written).not.toContain('session=');
  });

  it('main without a readable session reports that signed-in proof is missing', async () => {
    installFakeProduction({ googleConfigured: true });
    const failures = await main([
      '--origin',
      ORIGIN,
      '--storage-state',
      join(tmpdir(), 'missing-connector-probe-state.json'),
    ]);
    expect(failures).toBe(1);
  });
});
