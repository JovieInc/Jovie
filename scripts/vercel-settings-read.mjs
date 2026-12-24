#!/usr/bin/env node
/**
 * Read Vercel firewall, protection and firewall-event settings with every
 * value hidden unless its field is known to be safe to show.
 *
 *   node scripts/vercel-settings-read.mjs firewall
 *   node scripts/vercel-settings-read.mjs protection
 *   node scripts/vercel-settings-read.mjs events
 *
 * Reads the Jovie project; add `summer` to read Summer's, as in
 * `node scripts/vercel-settings-read.mjs firewall summer`.
 *
 * Uses the signed-in Vercel CLI, or VERCEL_TOKEN from the environment. The raw
 * response stays in memory: only the copied fields below are printed, and a
 * failed read never prints what the CLI or the API returned.
 */
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { vercelBin } from './lib/vercel-cli.mjs';

const PROJECTS = {
  jovie: 'prj_HPZm5iGtARQ2qef6g2xtjgFIGDVY',
  summer: 'prj_LaVQva346cjp5XfrbAIIQUln7tPH',
};
const TEAM_ID = 'team_bpNDbti6srVLYPKdmQLu4UgT';
export const HIDDEN = '[hidden]';

const words = text => new Set(text.split(' '));
const SAFE_VALUE_TYPES = words(
  'host path raw_path target_path route method protocol scheme environment domain_environment region response_code geo_as_number geo_city geo_continent geo_country geo_country_region bot_category bot_name bot_protection bot_status'
);
const HIDDEN_VALUE_TYPES = words(
  'cookie header query response_header user_agent ip_address ja3_digest ja4_digest rate_limit_api_id ruleset server_action shared_condition traffic_source trusted_source'
);
const TYPES = new Set([...SAFE_VALUE_TYPES, ...HIDDEN_VALUE_TYPES]);
const OPS = words('eq ex gt gte inc list lt lte neq nex ninc pre re sub suf');
const ACTIONS = words('allow bypass challenge deny log rate_limit redirect');
const ALGOS = words('fixed_window token_bucket');
const RATE_LIMIT_KEYS = words('ip ja4');
const METHODS = words('* DELETE GET HEAD OPTIONS PATCH POST PUT');
const MANAGED_RULES = words(
  'ai_bots bot_protection owasp traffic_sources vercel_ruleset'
);
const CRS_RULES = words('gen java lfi ma php rce rfi sd sf sqli xss');
const DEPLOYMENT_TYPES = words(
  'all all_except_custom_domains preview prod_deployment_urls_and_all_previews production'
);
const BYPASS_SCOPES = words(
  'automation-bypass integration-automation-bypass app-automation-bypass'
);
const EVENT_TYPES = words(
  'firewall-bypass-created firewall-bypass-deleted firewall-conditional-bypass-created firewall-conditional-bypass-deleted firewall-conditional-bypass-updated firewall-config-modified firewall-config-promoted firewall-config-removed firewall-managed-rulegroup-updated firewall-managed-ruleset-updated'
);
const QUERY_STRING = /[?&][^=\s]*=/;

const isRecord = value =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const list = value => (Array.isArray(value) ? value : []);
const present = value => value !== undefined && value !== null;
const hideIfPresent = value => (present(value) ? HIDDEN : undefined);
const known = (value, allowed) =>
  !present(value) ? undefined : allowed.has(value) ? value : HIDDEN;
const ofType = (value, type) =>
  !present(value) ? undefined : typeof value === type ? value : HIDDEN;

function safeText(value) {
  if (!present(value)) return undefined;
  if (typeof value === 'number') return value;
  return typeof value === 'string' && !QUERY_STRING.test(value)
    ? value
    : HIDDEN;
}

function readCondition(condition) {
  const { type, op, neg, key, value } = isRecord(condition) ? condition : {};
  const show = SAFE_VALUE_TYPES.has(type);
  return {
    type: known(type, TYPES) ?? HIDDEN,
    op: known(op, OPS),
    neg: ofType(neg, 'boolean'),
    key: hideIfPresent(key),
    value: !show
      ? hideIfPresent(value)
      : Array.isArray(value)
        ? value.map(item => safeText(item) ?? HIDDEN)
        : safeText(value),
  };
}

const readGroups = groups =>
  list(groups).map(group => list(group?.conditions).map(readCondition));

function readMitigation(mitigate) {
  if (!isRecord(mitigate)) return hideIfPresent(mitigate);
  const { rateLimit, redirect } = mitigate;
  return {
    action: known(mitigate.action, ACTIONS),
    actionDuration: /^(?:\d{1,6}[smhd]|permanent)$/.test(
      String(mitigate.actionDuration)
    )
      ? mitigate.actionDuration
      : hideIfPresent(mitigate.actionDuration),
    bypassSystem: ofType(mitigate.bypassSystem, 'boolean'),
    logHeaders: hideIfPresent(mitigate.logHeaders),
    rateLimit: isRecord(rateLimit)
      ? {
          action: known(rateLimit.action, ACTIONS),
          algo: known(rateLimit.algo, ALGOS),
          limit: ofType(rateLimit.limit, 'number'),
          window: ofType(rateLimit.window, 'number'),
          keys: list(rateLimit.keys).map(key => known(key, RATE_LIMIT_KEYS)),
        }
      : hideIfPresent(rateLimit),
    redirect: isRecord(redirect)
      ? {
          location: hideIfPresent(redirect.location),
          permanent: ofType(redirect.permanent, 'boolean'),
        }
      : hideIfPresent(redirect),
  };
}

const readRule = (rule, index) => ({
  order: index + 1,
  name: ofType(rule?.name, 'string'),
  active: ofType(rule?.active, 'boolean'),
  valid: ofType(rule?.valid, 'boolean'),
  description: hideIfPresent(rule?.description),
  conditionGroups: readGroups(rule?.conditionGroup),
  action: readMitigation(rule?.action?.mitigate),
});

function readToggles(rules, names) {
  const entries = Object.entries(isRecord(rules) ? rules : {});
  return {
    ...Object.fromEntries(
      entries
        .filter(([name]) => names.has(name))
        .map(([name, rule]) => [
          name,
          {
            active: ofType(rule?.active, 'boolean'),
            action: known(rule?.action, ACTIONS),
          },
        ])
    ),
    hiddenUnknown: entries.filter(([name]) => !names.has(name)).length,
  };
}

export function readFirewall(config) {
  return {
    version: ofType(config.version, 'number'),
    firewallEnabled: ofType(config.firewallEnabled, 'boolean'),
    rules: list(config.rules).map(readRule),
    sharedConditions: list(config.conditions).map(shared => ({
      name: ofType(shared?.name, 'string'),
      active: ofType(shared?.active, 'boolean'),
      description: hideIfPresent(shared?.description),
      conditionGroups: readGroups(shared?.conditionGroup),
    })),
    rulesets: Array.isArray(config.rulesets)
      ? config.rulesets.map(readRule)
      : Object.values(isRecord(config.rulesets) ? config.rulesets : {}).map(
          mitigate => ({ name: HIDDEN, action: readMitigation(mitigate) })
        ),
    managedRules: readToggles(config.managedRules, MANAGED_RULES),
    crs: readToggles(config.crs, CRS_RULES),
    ips: list(config.ips).map(entry => ({
      action: known(entry?.action, ACTIONS),
      hostname: safeText(entry?.hostname),
      ip: hideIfPresent(entry?.ip),
      notes: hideIfPresent(entry?.notes),
    })),
    botIdEnabled: ofType(config.botIdEnabled, 'boolean'),
    botIdRoutes: list(config.botIdRoutes).map(route => ({
      method: known(route?.method, METHODS),
      path: safeText(route?.path),
    })),
    logHeaders: hideIfPresent(config.logHeaders),
  };
}

export function readProtection(project) {
  const bypasses = Object.values(
    isRecord(project.protectionBypass) ? project.protectionBypass : {}
  );
  const deployment = setting =>
    isRecord(setting)
      ? { deploymentType: known(setting.deploymentType, DEPLOYMENT_TYPES) }
      : null;
  return {
    paused: ofType(project.paused, 'boolean') ?? null,
    ssoProtection: deployment(project.ssoProtection),
    passwordProtection: deployment(project.passwordProtection),
    trustedIps: deployment(project.trustedIps),
    protectionBypass: bypasses.map(bypass => ({
      scope: known(bypass?.scope, BYPASS_SCOPES),
      isEnvVar: ofType(bypass?.isEnvVar, 'boolean'),
      secret: HIDDEN,
    })),
  };
}

export function readEvents(response) {
  return list(response.events).map(event => ({
    at: Number.isFinite(event?.createdAt)
      ? new Date(event.createdAt).toISOString()
      : undefined,
    type: known(event?.type, EVENT_TYPES),
    by: ofType(event?.principal?.username ?? event?.user?.username, 'string'),
  }));
}

const READS = {
  firewall: {
    path: id =>
      `/v1/security/firewall/config/active?projectId=${id}&teamId=${TEAM_ID}`,
    has: 'rules',
    read: readFirewall,
  },
  protection: {
    path: id => `/v9/projects/${id}?teamId=${TEAM_ID}`,
    has: 'id',
    read: readProtection,
  },
  events: {
    path: id =>
      `/v3/events?teamId=${TEAM_ID}&projectIds=${id}&types=${[...EVENT_TYPES].join(',')}&limit=50`,
    has: 'events',
    read: readEvents,
  },
};

function fetchSettings(path) {
  const [command, ...prefix] = vercelBin();
  let output;
  try {
    output = execFileSync(
      command,
      [...prefix, 'api', path, '--method', 'GET', '--raw', '--non-interactive'],
      {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        timeout: 120_000,
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
  } catch {
    throw new Error(
      'The Vercel CLI read failed; its output is hidden. Check sign-in with "vercel whoami".'
    );
  }
  try {
    return JSON.parse(output);
  } catch {
    throw new Error('The Vercel response was not JSON; it is hidden.');
  }
}

export function readSettings(kind, project = 'jovie', fetch = fetchSettings) {
  if (!Object.hasOwn(READS, kind ?? '') || !Object.hasOwn(PROJECTS, project))
    throw new Error(
      'Usage: node scripts/vercel-settings-read.mjs firewall|protection|events [jovie|summer]'
    );
  const { path, has, read } = READS[kind];
  const settings = fetch(path(PROJECTS[project]));
  if (!isRecord(settings) || !Object.hasOwn(settings, has))
    throw new Error(
      'Vercel returned an error or an unexpected shape; it is hidden. Check sign-in and team access.'
    );
  return read(settings);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    console.log(
      JSON.stringify(readSettings(process.argv[2], process.argv[3]), null, 2)
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
