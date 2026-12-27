#!/usr/bin/env tsx
import {
  chmodSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'dotenv';
import { REQUIRED_SIGNUP_ONBOARDING_ENV_KEYS } from '@/lib/readiness/signup-onboarding';
import envContract from '../../../scripts/env-contract/contract.json';
import { resolveEnvFilePath } from './check-signup-readiness';

// @next/env expands `$NAME` references while loading dotenv files. Reject
// expansion syntax instead of risking a canonical value being silently changed.
const SAFE_UNQUOTED_ENV_VALUE = /^[^\s"'#$\\\0]+$/u;

// `vercel pull` writes this in place of every sensitive-typed variable. Next
// inlines NEXT_PUBLIC_* as text, so without the step below the browser ships
// the placeholder itself: jov.ie sent no browser errors to Sentry and mounted
// no analytics while the env contract still saw both keys as set.
const REDACTED_PULL_VALUE = ['[', 'SENSITIVE', ']'].join('');

/**
 * Production values every visitor's browser already receives. They are not
 * secrets. List one here only when Vercel stores it as sensitive.
 */
export const PUBLIC_BUILD_VALUES: Readonly<Record<string, string>> = {
  NEXT_PUBLIC_SENTRY_DSN:
    'https://da736fddd7d13787a1df93572014b870@o4510406034259968.ingest.us.sentry.io/4510479236792320',
};

const contractKeys: Readonly<
  Record<string, { readonly required?: readonly string[] } | undefined>
> = envContract.keys;

interface RedactedPublicValues {
  /** Lines that replace the placeholder. An empty value means "unset". */
  readonly overrides: readonly string[];
  /** Optional keys with no real value; the code's own default applies. */
  readonly unset: readonly string[];
}

/** Resolve every NEXT_PUBLIC_* key that `vercel pull` redacted. */
export function resolveRedactedPublicValues(
  contents: string,
  env: NodeJS.ProcessEnv
): RedactedPublicValues {
  const overrides: string[] = [];
  const unset: string[] = [];
  for (const [key, pulled] of Object.entries(parse(contents))) {
    if (!key.startsWith('NEXT_PUBLIC_') || pulled !== REDACTED_PULL_VALUE) {
      continue;
    }
    const value = [env[key], PUBLIC_BUILD_VALUES[key]].find(
      candidate =>
        candidate !== undefined &&
        candidate !== REDACTED_PULL_VALUE &&
        SAFE_UNQUOTED_ENV_VALUE.test(candidate)
    );
    if (value === undefined) {
      if (contractKeys[key]?.required?.includes('production')) {
        throw new Error(
          `Vercel redacted a required public build value: ${key}. Store it as a plain variable; every browser receives it.`
        );
      }
      unset.push(key);
    }
    overrides.push(`${key}=${value ?? ''}`);
  }
  return { overrides, unset };
}

interface ReconcileFileOps {
  readonly rename: typeof renameSync;
}

const DEFAULT_FILE_OPS: ReconcileFileOps = { rename: renameSync };

function requiredValue(
  env: NodeJS.ProcessEnv,
  key: (typeof REQUIRED_SIGNUP_ONBOARDING_ENV_KEYS)[number]
): string {
  const value = env[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Missing canonical build environment value: ${key}`);
  }
  return value;
}

function canonicalOverrides(env: NodeJS.ProcessEnv): string {
  return REQUIRED_SIGNUP_ONBOARDING_ENV_KEYS.map(key => {
    const value = requiredValue(env, key);
    if (!SAFE_UNQUOTED_ENV_VALUE.test(value)) {
      throw new Error(
        `Canonical build environment value is not safely serializable: ${key}`
      );
    }
    return `${key}=${value}`;
  }).join('\n');
}

export function reconcileVercelBuildEnv(
  path: string,
  env: NodeJS.ProcessEnv = process.env,
  fileOps: ReconcileFileOps = DEFAULT_FILE_OPS
): number {
  const lexicalPath = resolve(path);
  const stat = lstatSync(lexicalPath);
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new Error('Vercel build environment file must be a regular file');
  }
  const canonicalPath = realpathSync(lexicalPath);

  const original = readFileSync(canonicalPath, 'utf8');
  const overrides = canonicalOverrides(env);
  const separator =
    original.length === 0 || original.endsWith('\n') ? '' : '\n';
  const canonical = `${original}${separator}${overrides}\n`;
  const redacted = resolveRedactedPublicValues(canonical, env);
  for (const key of redacted.unset) {
    console.warn(
      `::warning::${key} is stored as sensitive in Vercel, so this build leaves it unset`
    );
  }
  const reconciled = [
    canonical,
    ...redacted.overrides.map(line => `${line}\n`),
  ].join('');

  const temporaryDirectory = mkdtempSync(`${canonicalPath}.reconcile-`);
  const temporaryPath = resolve(temporaryDirectory, 'environment');
  try {
    writeFileSync(temporaryPath, reconciled, {
      flag: 'wx',
      mode: 0o600,
    });
    fileOps.rename(temporaryPath, canonicalPath);
    chmodSync(canonicalPath, 0o600);
  } finally {
    rmSync(temporaryPath, { force: true });
    rmdirSync(temporaryDirectory);
  }

  return REQUIRED_SIGNUP_ONBOARDING_ENV_KEYS.length;
}

function fileArgument(argv: readonly string[]): string {
  const argument = argv.find(value => value.startsWith('--file='));
  return argument?.slice('--file='.length) ?? '.vercel/.env.production.local';
}

function main() {
  const path = resolveEnvFilePath(fileArgument(process.argv.slice(2)));
  const count = reconcileVercelBuildEnv(path);
  console.log(`[vercel-build-env] reconciled ${count} canonical keys`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    main();
  } catch (error) {
    console.error(
      `[vercel-build-env] failed: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
    process.exit(1);
  }
}
