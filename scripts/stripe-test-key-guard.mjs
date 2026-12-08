#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const ACTION = './.github/actions/assert-stripe-test-key';
// Production price drift is a GET-only read; custody/permissions are not provable from YAML.
export const ALLOWLIST = Object.freeze({
  '.github/workflows/remediation-sweep.yml:sweep': {
    secrets: ['STRIPE_READONLY_KEY'],
    reason:
      'Production price drift reads active recurring prices (scripts/lib/source-drift.mjs); optional restricted read-only key, not a test checkout.',
  },
});

function stripeSecrets(value) {
  if (value && typeof value === 'object')
    return Object.values(value).flatMap(stripeSecrets);
  return [
    ...String(value ?? '').matchAll(
      /\bsecrets\s*(?:\.\s*(STRIPE_\w+)|\[\s*['"](STRIPE_\w+)['"]\s*\])/gi
    ),
  ]
    .map(match => (match[1] ?? match[2]).toUpperCase())
    .filter(
      name =>
        /(?:KEY|SECRET)/.test(name) ||
        !/^STRIPE_(?:PRICE|PRODUCT|TEST_ACCOUNT)_/.test(name)
    );
}

function secretRef(value) {
  if (typeof value !== 'string') return null;
  const names = stripeSecrets(value);
  return names.length === 1 &&
    /^\$\{\{\s*secrets\s*(?:\.\s*\w+|\[\s*['"]\w+['"]\s*\])\s*\}\}$/i.test(
      value
    )
    ? names[0]
    : null;
}

export function checkWorkflow(path, source) {
  // Trusted archives share the source checkout's installed dependency generation.
  const require = createRequire(
    existsSync(join(process.cwd(), 'node_modules/js-yaml'))
      ? join(process.cwd(), 'package.json')
      : import.meta.url
  );
  const workflow = /** @type {Record<string, any> | null} */ (
    require('js-yaml').load(source)
  );
  const errors = [];
  for (const [id, job] of Object.entries(workflow?.jobs ?? {})) {
    const key = `${path}:${id}`;
    const secrets = new Set(stripeSecrets([workflow.env, job]));
    const allowed = ALLOWLIST[key]?.secrets ?? [];
    const required = [...secrets].filter(name => !allowed.includes(name));
    if (!required.length) continue;
    const steps = job.steps ?? [];
    const checkout = steps.findIndex(step =>
      step.uses?.startsWith('actions/checkout@')
    );
    const assertion = steps[checkout + 1];
    if (
      checkout < 0 ||
      assertion?.uses !== ACTION ||
      assertion.if !== undefined ||
      assertion['continue-on-error'] !== undefined
    ) {
      errors.push(
        `${key}: Stripe secrets require an unconditional assertion immediately after checkout`
      );
      continue;
    }
    const env = { ...workflow.env, ...job.env, ...assertion.env };
    const api = secretRef(env[assertion.with?.['api-key-env']]);
    const webhook = secretRef(env[assertion.with?.['webhook-secret-env']]);
    const checked = new Set([api, webhook]);
    if (!api || /WEBHOOK/.test(api) || (webhook && !/WEBHOOK/.test(webhook))) {
      errors.push(
        `${key}: assertion must bind an API key and any webhook signer to their secret sources`
      );
    }
    for (const name of required) {
      if (!checked.has(name))
        errors.push(
          `${key}: ${name} is not covered by the assertion inputs/env`
        );
    }
    // Checkout cannot consume the secret before the assertion runs.
    if (
      stripeSecrets(steps.slice(0, checkout + 1)).some(name =>
        required.includes(name)
      )
    ) {
      errors.push(`${key}: Stripe secret is consumed before its assertion`);
    }
  }
  return errors;
}

export function main(argv = process.argv.slice(2), root = process.cwd()) {
  const errors = [];
  const directory = join(root, '.github/workflows');
  let files;
  try {
    files = readdirSync(directory);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    files = [];
  }
  for (const file of files.filter(file => /\.ya?ml$/.test(file)).sort()) {
    const path = `.github/workflows/${file}`;
    try {
      errors.push(
        ...checkWorkflow(path, readFileSync(join(root, path), 'utf8'))
      );
    } catch {
      errors.push(`${path}: cannot parse workflow`);
    }
  }
  for (const error of errors) console.error(`stripe-test-key-guard: ${error}`);
  console.log(
    `stripe-test-key-guard: ${errors.length ? 'FAIL' : 'PASS'} (${errors.length} violations${argv.includes('--advisory') ? ', advisory qualification' : ''})`
  );
  return errors.length && !argv.includes('--advisory') ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  process.exitCode = main();
