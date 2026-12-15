import { Resolver } from 'node:dns/promises';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ALIAS_ROUTE_SURFACE,
  CANONICAL_SHADOW_SAMPLE as sample,
} from './alias-gate-certified-routes.mjs';

const ORIGIN = 'https://jov.ie';
const HOST = 'jov.ie';
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const IDENTITY_PATH = '/api/health/build-info';

function redirectTarget(response) {
  const location = response.headers.get('location');
  if (![301, 302, 303, 307, 308].includes(response.status) || !location) {
    return null;
  }
  try {
    const url = new URL(location, ORIGIN);
    return url.origin === ORIGIN && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function hasCanonicalLink(html) {
  return (html.match(/<link\b[^>]*>/gi) ?? []).some(
    tag =>
      /\srel=["']canonical["']/i.test(tag) &&
      tag.match(/\shref=["']([^"']+)["']/i)?.[1] ===
        ORIGIN + sample.canonicalPath
  );
}

async function boundedText(response) {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > MAX_BODY_BYTES) throw new Error('body limit exceeded');
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function resolveCanonicalDns(host) {
  const resolver = new Resolver({ timeout: 1000, tries: 1 });
  try {
    const addresses = await Promise.any([
      resolver.resolve4(host),
      resolver.resolve6(host),
    ]);
    return addresses.length > 0;
  } finally {
    resolver.cancel();
  }
}

export async function probeCanonicalHost({
  sha,
  deploymentId,
  fetchImpl = fetch,
  resolveDns = resolveCanonicalDns,
}) {
  const checks = {};
  let firstPartyRequests = 0;
  if (!/^[a-f0-9]{40}$/.test(sha) || !/^dpl_[a-zA-Z0-9]+$/.test(deploymentId)) {
    return {
      status: 'unknown',
      reason: 'missing-release-identity',
      checks,
      firstPartyRequests,
    };
  }

  const signal = AbortSignal.timeout(6000);
  async function request(path, evaluate) {
    const start = performance.now();
    let response;
    try {
      signal.throwIfAborted();
      firstPartyRequests++;
      response = await fetchImpl(ORIGIN + path, { redirect: 'manual', signal });
      return {
        status: (await evaluate(response)) ? 'pass' : 'fail',
        httpStatus: response.status,
        elapsedMs: Math.round(performance.now() - start),
      };
    } catch {
      return {
        status: 'unknown',
        elapsedMs: Math.round(performance.now() - start),
      };
    } finally {
      if (response?.body && !response.body.locked) {
        await response.body.cancel().catch(() => {});
      }
    }
  }

  const dns = Promise.resolve()
    .then(() => resolveDns(HOST))
    .then(
      ok => ({ status: ok ? 'pass' : 'fail' }),
      () => ({ status: 'unknown' })
    );
  const verifyIdentity = async response => {
    if (response.status !== 200) return false;
    let identity;
    try {
      identity = JSON.parse(await boundedText(response));
    } catch (error) {
      if (error instanceof SyntaxError) return false;
      throw error;
    }
    return (
      identity?.environment === 'production' &&
      identity.deploymentId === deploymentId &&
      /^[a-f0-9]{7,40}$/.test(identity.commitSha ?? '') &&
      sha.startsWith(identity.commitSha) &&
      /\bno-store\b/i.test(response.headers.get('cache-control') ?? '') &&
      !/\b(?:HIT|STALE)\b/i.test(response.headers.get('x-vercel-cache') ?? '')
    );
  };
  checks.identityBefore = await request(IDENTITY_PATH, verifyIdentity);
  if (checks.identityBefore.status === 'pass') {
    [
      checks.aliasRedirect,
      checks.semanticPage,
      checks.authCallback,
      checks.paymentReturnHost,
    ] = await Promise.all([
      request(
        sample.aliasPath,
        response =>
          redirectTarget(response)?.href === ORIGIN + sample.destination
      ),
      request(sample.destination, async response => {
        if (response.status !== 200) return false;
        const body = await boundedText(response);
        return (
          hasCanonicalLink(body) &&
          sample.affordances.some(testId =>
            body.includes(`data-testid="${testId}"`)
          )
        );
      }),
      request(
        '/api/auth/callback/google?error=access_denied',
        response => redirectTarget(response)?.pathname === '/api/auth/error'
      ),
      request('/testartist/tip/thank-you', async response => {
        if (response.status !== 200) return false;
        const body = await boundedText(response);
        return (
          /<meta\s+name=["']robots["']\s+content=["'][^"']*\bnoindex\b/i.test(
            body
          ) &&
          /<h1\b[^>]*\bid=["']payment-status-title["'][^>]*>Payment not verified<\/h1>/i.test(
            body
          )
        );
      }),
    ]);
    checks.identityAfter = await request(IDENTITY_PATH, verifyIdentity);
  }
  checks.dns = await dns;
  const results = Object.values(checks).map(check => check.status);
  return {
    status: results.includes('fail')
      ? 'fail'
      : results.includes('unknown')
        ? 'unknown'
        : 'pass',
    checks,
    firstPartyRequests,
  };
}

export function readBrowserRequests(text, { sha, deploymentId, host }) {
  if (!text || !host) return null;
  try {
    const routes = new Set();
    let requests = 0;
    for (const line of text.trim().split('\n')) {
      const row = JSON.parse(line);
      const count = row.hosts?.[host]?.requests;
      if (
        row.schema !== 'jovie.release-browser-traffic/v1' ||
        row.sha !== sha ||
        row.expectedDeploymentId !== deploymentId ||
        row.targetHost !== host ||
        row.runsPerRoute !== 5 ||
        !Number.isSafeInteger(count) ||
        count <= 0 ||
        !Array.isArray(row.routeIds)
      )
        return null;
      for (const route of row.routeIds) {
        if (!Object.hasOwn(ALIAS_ROUTE_SURFACE, route) || routes.has(route))
          return null;
        routes.add(route);
      }
      requests += count;
    }
    return routes.size === Object.keys(ALIAS_ROUTE_SURFACE).length
      ? requests
      : null;
  } catch {
    return null;
  }
}

export function compareCanonicalShadow({
  probe,
  browserStatus,
  canonicalRequests,
}) {
  const browser =
    browserStatus === 'passed'
      ? 'pass'
      : ['warn', 'failed'].includes(browserStatus)
        ? 'fail'
        : 'unknown';
  return {
    comparison:
      probe.status === 'unknown' || browser === 'unknown'
        ? 'inconclusive'
        : probe.status === browser
          ? 'agree'
          : 'disagree',
    browserStatus: browser === 'unknown' ? 'unknown' : browserStatus,
    traffic: {
      canonicalBrowserRequests: canonicalRequests,
      shadowRequests: probe.firstPartyRequests,
      canonicalWithShadowRequests:
        canonicalRequests === null
          ? null
          : canonicalRequests + probe.firstPartyRequests,
    },
  };
}

async function writeShadowReceipt() {
  const {
    RUNNER_TEMP: temp,
    EXPECTED_COMMIT_SHA: sha,
    EXPECTED_PRODUCTION_DEPLOYMENT_ID: deploymentId,
    CANONICAL_BROWSER_STATUS: browserStatus,
    RELEASE_LANE: lane,
    GITHUB_RUN_ID: runId,
    GITHUB_RUN_ATTEMPT: runAttempt,
  } = process.env;
  let canonicalRequests = null;
  try {
    canonicalRequests = readBrowserRequests(
      readFileSync(join(temp, 'alias-browser-traffic.ndjson'), 'utf8'),
      { sha, deploymentId, host: HOST }
    );
  } catch {
    canonicalRequests = null;
  }
  const probe = await probeCanonicalHost({ sha, deploymentId });
  const receipt = {
    schema: 'jovie.canonical-host-shadow/v1',
    runId,
    runAttempt,
    observedAt: new Date().toISOString(),
    sha,
    expectedDeploymentId: deploymentId,
    routeId: sample.routeId,
    candidateArtifact:
      lane === 'high'
        ? `alias-browser-traffic-candidate-${sha}-${runAttempt}`
        : null,
    probe,
    ...compareCanonicalShadow({
      probe,
      browserStatus,
      canonicalRequests,
    }),
  };
  writeFileSync(
    join(temp, 'canonical-host-shadow.json'),
    JSON.stringify(receipt, null, 2) + '\n'
  );
  console.log(
    `Canonical host shadow: ${receipt.comparison}, ${probe.firstPartyRequests} HTTP attempts.`
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await writeShadowReceipt().catch(() => {
    console.warn(
      '::warning::Unable to record the advisory canonical host shadow receipt.'
    );
  });
}
