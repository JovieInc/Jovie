#!/usr/bin/env node
// Provisions the Jovie Staging desktop app's firewall access on this Mac.
//
// The staging build sends `x-jovie-staging-access` (read from the macOS
// Keychain) so a staging-only Vercel WAF bypass rule lets the Electron shell
// past Bot Protection. This script makes both ends match:
//
//   1. Reads the Jovie project's active firewall config with the Vercel CLI.
//   2. Reuses the access value of the existing staging rule, or generates a
//      new one and inserts the rule (host staging.jov.ie AND header match,
//      action bypass). jov.ie and every other rule are left untouched.
//   3. Writes the value into the login Keychain through `security -i` stdin,
//      so it never appears in argv, stdout, logs or an agent's context.
//   4. Probes staging.jov.ie with and without the header and prints statuses.
//
// The value only ever lives in memory here, in the firewall rule and in the
// Keychain. Nothing prints it. Run on the Mac that runs Jovie Staging, with
// the Vercel CLI signed in to the Jovie team:
//
//   pnpm --filter @jovie/desktop staging-access:provision
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const PROJECT_ID = 'prj_HPZm5iGtARQ2qef6g2xtjgFIGDVY';
export const TEAM_ID = 'team_bpNDbti6srVLYPKdmQLu4UgT';
export const STAGING_HOST = 'staging.jov.ie';
export const HEADER = 'x-jovie-staging-access';
export const RULE_NAME = 'Jovie Staging desktop access';
export const KEYCHAIN_SERVICE = 'app.jov.ie.staging.firewall-access';
export const KEYCHAIN_ACCOUNT = 'jovie-staging';
const VALUE_SHAPE = /^[A-Za-z0-9_-]{32,128}$/;

export function generateAccessValue(random = randomBytes) {
  return random(32).toString('base64url');
}

export function buildRule(value) {
  if (!VALUE_SHAPE.test(value))
    throw new Error('access value has the wrong shape');
  return {
    name: RULE_NAME,
    description:
      'Lets the Jovie Staging desktop app past Bot Protection on staging.jov.ie only. Value lives in the Mac Keychain.',
    active: true,
    conditionGroup: [
      {
        conditions: [
          { type: 'host', op: 'eq', value: STAGING_HOST },
          { type: 'header', op: 'eq', key: HEADER, value },
        ],
      },
    ],
    action: { mitigate: { action: 'bypass' } },
  };
}

// Returns the access value of the existing staging rule, or null. Only a rule
// scoped to exactly staging.jov.ie with our header and a bypass action counts.
export function findExistingValue(config) {
  for (const rule of config?.rules ?? []) {
    if (rule?.name !== RULE_NAME || rule?.action?.mitigate?.action !== 'bypass')
      continue;
    for (const group of rule.conditionGroup ?? []) {
      const conds = group?.conditions ?? [];
      const hostOk = conds.some(
        c => c.type === 'host' && c.op === 'eq' && c.value === STAGING_HOST
      );
      const header = conds.find(
        c => c.type === 'header' && c.key === HEADER && c.op === 'eq'
      );
      const onlyThese = conds.every(
        c => c.type === 'host' || c.type === 'header'
      );
      if (
        hostOk &&
        onlyThese &&
        header &&
        VALUE_SHAPE.test(String(header.value ?? ''))
      ) {
        return header.value;
      }
    }
  }
  return null;
}

// Redacts the value from any text before it reaches the terminal.
export function redact(text, value) {
  const s = String(text ?? '');
  return value ? s.split(value).join('[redacted]') : s;
}

export function keychainCommand(value) {
  if (!VALUE_SHAPE.test(value))
    throw new Error('access value has the wrong shape');
  // Value shape is [A-Za-z0-9_-], so it needs no quoting inside `security -i`.
  return `add-generic-password -U -s ${KEYCHAIN_SERVICE} -a ${KEYCHAIN_ACCOUNT} -w ${value}\n`;
}

// JSON.parse errors can quote the input, which may hold the value.
function parseConfig(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('could not read the firewall config from the Vercel CLI');
  }
}

function vercelApi(args, { input, value } = {}) {
  const res = spawnSync(
    process.env.VERCEL_BIN ?? 'vercel',
    ['api', ...args, '--non-interactive'],
    {
      encoding: 'utf8',
      input,
      stdio: ['pipe', 'pipe', 'pipe'],
    }
  );
  if (res.status !== 0) {
    throw new Error(
      `vercel api failed: ${redact(res.stderr, value).trim().slice(0, 400)}`
    );
  }
  return res.stdout;
}

async function probe(withHeader, value) {
  const res = await fetch(`https://${STAGING_HOST}/`, {
    redirect: 'manual',
    headers: withHeader ? { [HEADER]: value } : {},
  });
  return {
    status: res.status,
    mitigated: res.headers.get('x-vercel-mitigated') ?? 'none',
  };
}

export async function main() {
  if (process.platform !== 'darwin') {
    console.error('Run this on the Mac that runs Jovie Staging.');
    process.exit(1);
  }
  const q = `projectId=${PROJECT_ID}&teamId=${TEAM_ID}`;
  const config = parseConfig(
    vercelApi([`/v1/security/firewall/config/active?${q}`, '--raw'])
  );
  let value = findExistingValue(config);
  if (value) {
    console.log('Staging access rule already exists; reusing it.');
  } else {
    value = generateAccessValue();
    const body = JSON.stringify({
      action: 'rules.insert',
      id: null,
      value: buildRule(value),
    });
    vercelApi(
      [
        `/v1/security/firewall/config?${q}`,
        '-X',
        'PATCH',
        '--input',
        '-',
        '--silent',
      ],
      {
        input: body,
        value,
      }
    );
    const after = parseConfig(
      vercelApi([`/v1/security/firewall/config/active?${q}`, '--raw'])
    );
    if (findExistingValue(after) !== value)
      throw new Error('rule insert did not show up in the active config');
    console.log('Added the staging-only bypass rule.');
  }

  const kc = spawnSync('/usr/bin/security', ['-i'], {
    input: keychainCommand(value),
    stdio: ['pipe', 'ignore', 'pipe'],
    encoding: 'utf8',
  });
  if (kc.status !== 0)
    throw new Error(
      `Keychain write failed: ${redact(kc.stderr, value).trim()}`
    );
  console.log(`Stored the value in the login Keychain (${KEYCHAIN_SERVICE}).`);

  // Rule changes take a few seconds to reach the edge.
  await new Promise(r => setTimeout(r, 5_000));
  const [withH, without] = [
    await probe(true, value),
    await probe(false, value),
  ];
  console.log(
    `staging.jov.ie with header: ${withH.status} (mitigated: ${withH.mitigated})`
  );
  console.log(
    `staging.jov.ie without header: ${without.status} (mitigated: ${without.mitigated})`
  );
  if (withH.mitigated !== 'none') {
    console.error(
      'The header did not bypass the checkpoint yet. Re-run in a minute.'
    );
    process.exit(2);
  }
  console.log('Done. Quit and reopen Jovie Staging.');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch(err => {
    console.error(err.message);
    process.exit(1);
  });
}
