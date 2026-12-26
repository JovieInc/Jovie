#!/usr/bin/env tsx
/**
 * Connector outcome probe: proves every OAuth connector on Settings can reach
 * its provider's consent screen on a landed production deployment.
 *
 * A 200 on /app/settings/connectors proved nothing: the page renders with
 * every Connect button disabled when a provider's OAuth setup is missing.
 * This probe judges outcomes instead, per connector:
 *   1. advertised by an enabled action on the signed-in Settings card;
 *   2. signed in, its Settings card is connectable (no unavailable copy);
 *   3. signed in, its authorize route redirects to the provider with a
 *      client_id, the expected callback and the registry scopes;
 *   4. the provider accepts that client and the callback real users send
 *      (redirect_uri on the canonical origin) without an OAuth error page.
 * Nothing consents and nothing is written: the probe stops before sign-in at
 * the provider. Output names hosts and parameter presence, never values.
 *
 * Usage: tsx scripts/connector-outcome-probe.ts --origin <exact deployment>
 *          [--canonical-origin https://jov.ie] [--storage-state <playwright.json>]
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Window } from 'happy-dom';
import { APP_ROUTES } from '@/constants/routes';
import {
  type ConnectorOAuthBundle,
  type ConnectorProviderId,
  getConnectorDefinitions,
  getOAuthScopesForBundle,
} from '@/lib/connectors/registry';
import { inlineStreamedSegments } from '@/lib/seo/geo-certification';

export interface ProbeResult {
  readonly provider: ConnectorProviderId | 'settings';
  readonly check: string;
  readonly ok: boolean;
  readonly detail: string;
}

interface StoredCookie {
  readonly name: string;
  readonly value: string;
  readonly domain: string;
  readonly path?: string;
}

const PROVIDER_AUTHORIZE: Record<ConnectorOAuthBundle, string> = {
  google: 'https://accounts.google.com/o/oauth2/v2/auth',
  youtube: 'https://accounts.google.com/o/oauth2/v2/auth',
  spotify: 'https://accounts.spotify.com/authorize',
};

const UNAVAILABLE_COPY =
  /setup is unavailable|cannot be connected yet|could not be read|connection is unavailable|select an identity/i;
const PAGE_ERROR_COPY =
  /Unable to load your account connections|Failed to load connections settings/i;
const PROVIDER_ERROR_COPY =
  /INVALID_CLIENT|invalid_client|redirect_uri_mismatch|invalid_request|unauthorized_client|Missing required parameter/;

export function advertisedConnectorFailures(
  html: string,
  definitions = getConnectorDefinitions()
): ProbeResult[] {
  // The public directory retired to /developers (JOV-17954). Settings
  // is where the app offers connections. Unconfigured cards still have
  // a name and description, so require the actual action for this provider.
  const template = new Window().document.createElement('template');
  template.innerHTML = inlineStreamedSegments(html);
  const settings = template.content;
  return definitions
    .filter(
      definition =>
        definition.platforms.includes('web') &&
        definition.capabilities.some(c => c.availability === 'available')
    )
    .map(definition => {
      const card = settings
        .querySelector(`[data-testid="connector-detail-${definition.id}"]`)
        ?.closest('[data-status]');
      const status = card?.getAttribute('data-status');
      const action =
        status === 'connected' || status === 'syncing'
          ? 'Disconnect'
          : status === 'not_connected'
            ? 'Connect'
            : 'Reconnect';
      const ok = Array.from(card?.querySelectorAll('button') ?? []).some(
        button =>
          !button.closest(
            '[disabled], [hidden], [inert], [aria-hidden="true"], [aria-disabled="true"]'
          ) &&
          button.textContent?.replace(/\s+/g, ' ').trim() ===
            `${action} ${definition.label}`
      );
      return {
        provider: definition.id,
        check: 'advertised',
        ok,
        detail: ok
          ? `${action} available on ${APP_ROUTES.SETTINGS_CONNECTORS}`
          : `no enabled ${action} action on ${APP_ROUTES.SETTINGS_CONNECTORS}`,
      };
    });
}

function textOf(fragment: string): string {
  return fragment
    .replace(/<!--.*?-->/gs, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

export function settingsCardFailures(
  html: string,
  definitions = getConnectorDefinitions()
): ProbeResult[] {
  if (PAGE_ERROR_COPY.test(textOf(html))) {
    return [
      {
        provider: 'settings',
        check: 'settings-card',
        ok: false,
        detail: 'Settings rendered its page error instead of connector cards',
      },
    ];
  }
  return definitions.map(definition => {
    const match = new RegExp(
      `data-testid="connector-detail-${definition.id}"[^>]*>(.*?)</p>`,
      's'
    ).exec(html);
    if (!match) {
      return {
        provider: definition.id,
        check: 'settings-card',
        ok: false,
        detail: 'no card rendered on Settings',
      };
    }
    const detail = textOf(match[1] ?? '');
    const ok = !UNAVAILABLE_COPY.test(detail);
    return {
      provider: definition.id,
      check: 'settings-card',
      ok,
      detail: ok
        ? 'card is connectable'
        : `card shows "${detail.slice(0, 120)}"`,
    };
  });
}

export function creatorProfileIdFrom(html: string): string | null {
  const match = /creatorProfileId\\*"\s*:\s*\\*"([0-9a-f-]{36})\\*"/i.exec(
    html
  );
  return match?.[1] ?? null;
}

/** Judges the authorize hop; returns the provider URL users would be sent to. */
export function judgeAuthorizeRedirect(input: {
  readonly bundle: ConnectorOAuthBundle;
  readonly status: number;
  readonly location: string | null;
  readonly origin: string;
  readonly canonicalOrigin: string;
}): { ok: boolean; detail: string; providerUrl?: URL } {
  const { bundle, status, location } = input;
  if (status < 300 || status >= 400 || !location) {
    return {
      ok: false,
      detail: `authorize returned HTTP ${status}, no redirect`,
    };
  }
  const target = new URL(location, input.origin);
  const expected = new URL(PROVIDER_AUTHORIZE[bundle]);
  if (
    target.origin !== expected.origin ||
    target.pathname !== expected.pathname
  ) {
    const error = target.searchParams.get('error');
    return {
      ok: false,
      detail: error
        ? `authorize sent the user back with error=${error}`
        : `authorize redirected to ${target.origin}${target.pathname}, not the provider`,
    };
  }
  const problems: string[] = [];
  if (!target.searchParams.get('client_id')) problems.push('client_id empty');
  const redirectUri = target.searchParams.get('redirect_uri') ?? '';
  const callbackPath = `/api/connectors/${bundle}/callback`;
  const allowed = [input.origin, input.canonicalOrigin].map(
    base => `${base}${callbackPath}`
  );
  if (!allowed.includes(redirectUri)) {
    problems.push(`redirect_uri is not ${callbackPath} on this origin`);
  }
  const scopes = (target.searchParams.get('scope') ?? '').split(/\s+/);
  const missing = getOAuthScopesForBundle(bundle).filter(
    scope => !scopes.includes(scope)
  );
  if (missing.length > 0)
    problems.push(`${missing.length} registry scopes missing`);
  if (!target.searchParams.get('state')) problems.push('state missing');
  return problems.length > 0
    ? { ok: false, detail: problems.join('; ') }
    : {
        ok: true,
        detail: `redirects to ${expected.host}`,
        providerUrl: target,
      };
}

/** Real users start on the canonical origin; probe the URI they would send. */
export function asCanonicalProviderUrl(
  providerUrl: URL,
  bundle: ConnectorOAuthBundle,
  canonicalOrigin: string
): URL {
  const url = new URL(providerUrl);
  const redirectUri = url.searchParams.get('redirect_uri') ?? '';
  if (!redirectUri.startsWith(canonicalOrigin)) {
    url.searchParams.set(
      'redirect_uri',
      `${canonicalOrigin}/api/connectors/${bundle}/callback`
    );
  }
  return url;
}

export function judgeProviderResponse(input: {
  readonly status: number;
  readonly location: string | null;
  readonly body: string;
}): { ok: boolean; detail: string } {
  const location = input.location ?? '';
  if (/\/oauth\/error|[?&]error=/.test(location)) {
    const reason = /authError=([^&]+)/.exec(location)?.[1];
    const decoded = reason
      ? Buffer.from(decodeURIComponent(reason), 'base64')
          .toString('latin1')
          .replace(/[^\x20-\x7e]+/g, ' ')
          .trim()
          .slice(0, 160)
      : 'provider error page';
    return { ok: false, detail: `provider rejected the request: ${decoded}` };
  }
  const bodyError = PROVIDER_ERROR_COPY.exec(input.body)?.[0];
  if (input.status >= 400 || bodyError) {
    return {
      ok: false,
      detail: `provider answered HTTP ${input.status}${bodyError ? ` (${bodyError})` : ''}`,
    };
  }
  return {
    ok: true,
    detail: `provider accepted the client (HTTP ${input.status})`,
  };
}

function cookieHeader(cookies: readonly StoredCookie[], url: URL): string {
  return cookies
    .filter(cookie => {
      const domain = cookie.domain.replace(/^\./, '');
      return (
        (url.hostname === domain || url.hostname.endsWith(`.${domain}`)) &&
        url.pathname.startsWith(cookie.path ?? '/')
      );
    })
    .map(cookie => `${cookie.name}=${cookie.value}`)
    .join('; ');
}

async function get(
  url: URL,
  cookies: readonly StoredCookie[] = []
): Promise<{ status: number; location: string | null; body: string }> {
  const header = cookieHeader(cookies, url);
  const response = await fetch(url, {
    redirect: 'manual',
    headers: header ? { cookie: header } : {},
    signal: AbortSignal.timeout(20_000),
  });
  const body = await response.text().catch(() => '');
  return {
    status: response.status,
    location: response.headers.get('location'),
    body,
  };
}

export async function runProbe(options: {
  readonly origin: string;
  readonly canonicalOrigin: string;
  readonly cookies: readonly StoredCookie[] | null;
}): Promise<ProbeResult[]> {
  const { origin, canonicalOrigin, cookies } = options;
  const definitions = getConnectorDefinitions();
  const results: ProbeResult[] = [];
  if (!cookies) {
    results.push({
      provider: 'settings',
      check: 'signed-in',
      ok: false,
      detail: 'no signed-in session: Settings and authorize were not proven',
    });
    return results;
  }
  const settings = await get(
    new URL(APP_ROUTES.SETTINGS_CONNECTORS, origin),
    cookies
  );
  if (settings.status !== 200) {
    results.push({
      provider: 'settings',
      check: 'signed-in',
      ok: false,
      detail: `Settings returned HTTP ${settings.status} for the signed-in session`,
    });
    return results;
  }
  results.push(...advertisedConnectorFailures(settings.body, definitions));
  results.push(...settingsCardFailures(settings.body, definitions));
  const profileId = creatorProfileIdFrom(settings.body);

  for (const definition of definitions) {
    const bundle = definition.oauthBundle;
    const authorize = new URL(`/api/connectors/${bundle}/authorize`, origin);
    authorize.searchParams.set('returnTo', APP_ROUTES.SETTINGS_CONNECTORS);
    if (definition.accountScope === 'identity') {
      if (!profileId) {
        results.push({
          provider: definition.id,
          check: 'authorize',
          ok: false,
          detail: 'Settings has no selected identity to connect with',
        });
        continue;
      }
      authorize.searchParams.set('creatorProfileId', profileId);
    }
    const hop = await get(authorize, cookies);
    const verdict = judgeAuthorizeRedirect({
      bundle,
      status: hop.status,
      location: hop.location,
      origin,
      canonicalOrigin,
    });
    results.push({ provider: definition.id, check: 'authorize', ...verdict });
    if (!verdict.providerUrl) continue;
    const provider = await get(
      asCanonicalProviderUrl(verdict.providerUrl, bundle, canonicalOrigin)
    );
    results.push({
      provider: definition.id,
      check: 'provider-accepts',
      ...judgeProviderResponse(provider),
    });
  }
  return results;
}

export function formatResults(results: readonly ProbeResult[]): string {
  return results
    .map(r => `${r.ok ? 'PASS' : 'FAIL'} ${r.provider} ${r.check}: ${r.detail}`)
    .join('\n');
}

function argument(argv: readonly string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
}

/** Prints the report; resolves to the number of failed checks. */
export async function main(
  argv: readonly string[] = process.argv.slice(2)
): Promise<number> {
  const origin = new URL(argument(argv, '--origin') ?? '').origin;
  const canonicalOrigin = new URL(
    argument(argv, '--canonical-origin') ?? 'https://jov.ie'
  ).origin;
  const statePath = argument(argv, '--storage-state');
  let cookies: StoredCookie[] | null = null;
  if (statePath) {
    try {
      cookies =
        (
          JSON.parse(readFileSync(statePath, 'utf8')) as {
            cookies?: StoredCookie[];
          }
        ).cookies ?? null;
    } catch {
      cookies = null;
    }
  }
  const results = await runProbe({ origin, canonicalOrigin, cookies });
  const report = formatResults(results);
  console.log(report);
  const failed = results.filter(result => !result.ok);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### Connector outcomes\n\n\`\`\`text\n${report}\n\`\`\`\n`
    );
  }
  if (failed.length > 0) {
    console.error(
      `::error::${failed.length} connector outcome checks failed; Settings connectors do not all reach their provider.`
    );
  }
  return failed.length;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().then(
    failures => {
      if (failures > 0) process.exitCode = 1;
    },
    error => {
      console.error(
        `::error::connector outcome probe crashed: ${error instanceof Error ? error.message : String(error)}`
      );
      process.exitCode = 1;
    }
  );
}
