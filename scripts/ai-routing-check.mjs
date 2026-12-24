#!/usr/bin/env node
/**
 * node scripts/ai-routing-check.mjs [--days 2] [--json] [--record <jsonl>] [--vercel]
 *   [--pools-only] [--profiles-dir <systemd drop-in dir>]
 *
 * Compares the documented AI routing (apps/web/lib/ai/routing.json) with the
 * live deployment: Gateway spend by key and model against each caller's declared
 * ceiling, month-to-date spend by key against each key's monthly limit in
 * ops/registry/spend.json (warn at 80%, fail at 100%), the Workers AI relay
 * health, the Vercel env flags that switch a route on, and Gateway credit
 * runway (page under 3 days). Exits 1 on any high or
 * critical finding; an exhausted Gateway budget (402 or spend cap) is reported
 * as a gateway-runway finding with budgetExhausted: true and exits 75
 * (EX_TEMPFAIL), never a crash. --record appends the per-provider $/day
 * snapshot (measure everything) to a JSONL ledger. Reads AI_GATEWAY_API_KEY from the environment
 * and never prints it.
 *
 * Subsidy pools: the ledger policy in routing.json is always checked. With host
 * profiles (CODEX_LANE_SUBSCRIPTION_PROFILES in the environment, or the systemd
 * drop-ins under --profiles-dir, e.g. ~/.config/systemd/user/jovie-lanes.service.d
 * on Gem) every signed-in alias must be a ledgered pool and back. --pools-only runs
 * just that check, with no Gateway key and no network.
 *
 * api-budget: ai-gateway 16/hr - cost-gate tick every 15 min, 3 report reads and 1 credits read per run
 * api-budget: cloudflare-api 8/hr - one Workers AI analytics query per cost-gate tick
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createApiClient, EX_TEMPFAIL } from '../packages/api-client/client.ts';
import { providerSpec } from '../packages/api-client/contract.ts';
import { hashCredential } from '../packages/api-client/store.ts';
import { fetchRows } from './ai-gateway-report.mjs';
import { evaluateKeyLimits } from './lib/ai-key-limits.mjs';
import {
  budgetExhaustedResult,
  evaluateRouting,
  evaluateSubsidyPools,
  profilesFromDropIns,
  workersAiUsdByDay,
} from './lib/ai-routing-drift.mjs';
import { readGatewayCredits } from './lib/credentials-live-reads.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const ROUTING_PATH = resolve(ROOT, 'apps/web/lib/ai/routing.json');
export const SPEND_PATH = resolve(ROOT, 'ops/registry/spend.json');
/** Public, unauthenticated /health of each relay Worker the routing depends on. */
export const RELAYS = {
  'jovie-workers-ai': 'https://jovie-workers-ai.tim-fd8.workers.dev/health',
  'summer-workers-ai': 'https://summer-workers-ai.tim-fd8.workers.dev/health',
};

async function relayHealth(fetchImpl) {
  const out = {};
  for (const [name, url] of Object.entries(RELAYS)) {
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(8000) });
      out[name] = res.ok ? 'ok' : `http-${res.status}`;
    } catch (error) {
      out[name] = error instanceof Error ? error.name : 'unreachable';
    }
  }
  return out;
}

const CLOUDFLARE_ACCOUNT_ID = 'fd8a6fcfa0ff0b708dbae942af18c49b';

/**
 * Workers AI usage by day from Cloudflare's GraphQL analytics (neurons x list
 * price; billed to the account, not to Startup credits since 2026-12-01). Optional: needs CLOUDFLARE_API_TOKEN
 * or a local wrangler login, so CI without either reports null.
 */
export async function readWorkersAiByDay(days, fetchImpl, env = process.env) {
  const tokens = [];
  if (env.CLOUDFLARE_API_TOKEN) tokens.push(env.CLOUDFLARE_API_TOKEN);
  const login = spawnSync('wrangler', ['auth', 'token'], {
    encoding: 'utf8',
    timeout: 30_000,
  });
  if (login.status === 0) tokens.push(login.stdout.trim().split('\n').pop());
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const until = new Date(Date.now() + 864e5).toISOString();
  const query = `query { viewer { accounts(filter:{accountTag:"${CLOUDFLARE_ACCOUNT_ID}"}) { aiInferenceAdaptiveGroups(limit:200, filter:{datetime_geq:"${since}", datetime_leq:"${until}"}) { dimensions { date } sum { totalNeurons } } } } }`;
  // A scoped API token may lack analytics access; fall through to the next one.
  for (const token of tokens) {
    try {
      // Through the shared client layer (budget, retry, ledger), like every provider call.
      const client = createApiClient({
        provider: 'cloudflare',
        credential: hashCredential('cloudflare', token),
        fetch: fetchImpl,
      });
      const res = await client.request({
        url: `https://${providerSpec('cloudflare').hosts[0]}/client/v4/graphql`,
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ query }),
        priority: 'report',
        maxAttempts: 1,
      });
      if (res.status < 200 || res.status >= 300) continue;
      const body =
        /** @type {{ data?: { viewer?: { accounts?: { aiInferenceAdaptiveGroups?: unknown }[] } } } | null} */ (
          res.json()
        );
      const groups =
        body?.data?.viewer?.accounts?.[0]?.aiInferenceAdaptiveGroups;
      if (Array.isArray(groups)) return workersAiUsdByDay(groups);
    } catch {
      // try the next token
    }
  }
  return null;
}

/** Production env NAMES (never values) for each project a route declares. */
function vercelEnvNames(routing) {
  const out = {};
  const projects = new Set(
    (routing.callers ?? [])
      .map(caller => caller.liveFlags?.vercelProject)
      .filter(Boolean)
  );
  for (const project of projects) {
    const res = spawnSync(
      'vercel',
      ['env', 'ls', 'production', '--project', project],
      { encoding: 'utf8', timeout: 60_000 }
    );
    if (res.status !== 0) continue;
    out[project] = res.stdout
      .split('\n')
      .map(line => line.trim().split(/\s+/u)[0])
      .filter(name => /^[A-Z][A-Z0-9_]+$/u.test(name));
  }
  return out;
}

/** Host subscription profiles (aliases, homes, slots, emailSha256), or null when not on a host. */
export function hostProfiles(profilesDir, env = process.env) {
  if (profilesDir) {
    // systemd applies drop-ins in lexical order; the last assignment wins.
    const files = readdirSync(profilesDir)
      .filter(name => name.endsWith('.conf'))
      .sort();
    return profilesFromDropIns(
      files.map(name => readFileSync(join(profilesDir, name), 'utf8'))
    );
  }
  const raw = env.CODEX_LANE_SUBSCRIPTION_PROFILES;
  return raw ? JSON.parse(raw) : null;
}

export async function main(
  argv = process.argv.slice(2),
  env = process.env,
  fetchImpl = fetch
) {
  const flag = name => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const routing = JSON.parse(readFileSync(ROUTING_PATH, 'utf8'));
  const profiles = hostProfiles(flag('--profiles-dir'), env);
  if (argv.includes('--pools-only')) {
    const findings = evaluateSubsidyPools({ routing, profiles });
    if (argv.includes('--json'))
      console.log(
        JSON.stringify(
          {
            schema: 'jovie.subsidy-pool-check/v1',
            checkedAt: new Date().toISOString(),
            hostProfiles: profiles ? Object.keys(profiles).sort() : null,
            findings,
          },
          null,
          2
        )
      );
    else {
      console.log(
        `Subsidy pool ledger: ${routing.subsidyPools?.pools?.length ?? 0} pools, floor ${routing.subsidyPools?.policy?.floorPercent}%, host aliases ${profiles ? Object.keys(profiles).sort().join(', ') : 'not read'}`
      );
      for (const f of findings) console.log(`  [${f.severity}] ${f.message}`);
      if (findings.length === 0) console.log('  no drift');
    }
    return findings.some(f => ['high', 'critical'].includes(f.severity))
      ? 1
      : 0;
  }
  const apiKey = env.AI_GATEWAY_API_KEY;
  if (!apiKey) {
    console.error('ai-routing-check: AI_GATEWAY_API_KEY is not set');
    return 2;
  }
  const days = Number(flag('--days')) || 2;
  // fetchRows spans start_date = today - n through tomorrow, so n days back is
  // n + 1 calendar days. Ask for days - 1 so the per-day rate divides the
  // window it measured (it read a stale day and over-reported by ~50%).
  const span = Math.max(0, days - 1);
  let keyRows;
  let modelRows;
  try {
    [keyRows, modelRows] = await Promise.all([
      fetchRows('api_key_name', span, apiKey, fetchImpl),
      fetchRows('model', span, apiKey, fetchImpl),
    ]);
  } catch (error) {
    if (error?.kind !== 'budget_exhausted') throw error;
    const record = {
      ...budgetExhaustedResult({ days, reason: error.message }),
      checkedAt: new Date().toISOString(),
      gatewayBalanceUsd: null,
    };
    if (argv.includes('--json')) console.log(JSON.stringify(record, null, 2));
    else console.log(`  [critical] ${record.findings[0].message}`);
    return EX_TEMPFAIL;
  }
  // Month to date: fetchRows starts n UTC days back, so n = day of month - 1 starts on the 1st.
  let monthRows = [];
  let monthReadError = null;
  try {
    monthRows = await fetchRows(
      'api_key_name',
      new Date().getUTCDate() - 1,
      apiKey,
      fetchImpl
    );
  } catch (error) {
    monthReadError = error instanceof Error ? error.message : String(error);
  }
  const creditsRead = await readGatewayCredits({
    token: apiKey,
    fetchImpl,
    now: Date.now,
  });
  const result = evaluateRouting({
    routing,
    keyRows,
    modelRows,
    days,
    credits: creditsRead.ok ? creditsRead.value : null,
    health: await relayHealth(fetchImpl),
    envNames: argv.includes('--vercel') ? vercelEnvNames(routing) : null,
    workersAiByDay: await readWorkersAiByDay(days, fetchImpl, env),
    profiles,
  });
  const keyLimits = evaluateKeyLimits({
    spend: JSON.parse(readFileSync(SPEND_PATH, 'utf8')),
    monthRows,
    readError: monthReadError,
  });
  result.findings.push(...keyLimits.findings);
  result.keyLimits = keyLimits.limits;
  const record = {
    ...result,
    checkedAt: new Date().toISOString(),
    gatewayBalanceUsd: creditsRead.ok ? creditsRead.value.balanceUsd : null,
  };
  const ledger = flag('--record');
  if (ledger) appendFileSync(ledger, `${JSON.stringify(record)}\n`);
  if (argv.includes('--json')) console.log(JSON.stringify(record, null, 2));
  else {
    console.log(
      `AI routing check (last ${days}d): Gateway $${result.gatewayUsdPerDay}/day, Workers AI $${result.workersAiUsdPerDay ?? 'n/a'}/day, Gateway runway ${result.runwayDays ?? 'n/a'} days`
    );
    for (const [key, v] of Object.entries(result.byKey))
      console.log(
        `  ${key.padEnd(34)} $${v.usdPerDay}/day  ceiling ${v.ceilingUsdPerDay ?? 'undeclared'}`
      );
    for (const l of result.keyLimits ?? [])
      console.log(
        `  ${l.keyName.padEnd(34)} month to date ${l.spentUsd === null ? l.status : `$${l.spentUsd} (${l.percent}%)`} of $${l.limitUsd} limit`
      );
    for (const f of result.findings)
      console.log(`  [${f.severity}] ${f.message}`);
    if (result.findings.length === 0) console.log('  no drift');
  }
  return result.findings.some(f => ['high', 'critical'].includes(f.severity))
    ? 1
    : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  main().then(code => process.exit(code));
