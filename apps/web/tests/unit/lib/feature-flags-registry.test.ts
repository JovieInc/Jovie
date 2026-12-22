import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  APP_FLAG_DEFAULTS,
  APP_FLAG_KEYS,
  APP_FLAG_TO_STATSIG_GATE,
  LEGACY_STATSIG_GATE_KEYS,
  LOCAL_DEFAULT_ONLY_FLAGS,
} from '@/lib/flags/contracts';

const SOURCE_DIRECTORIES = [
  'app',
  'components',
  'data',
  'hooks',
  'lib',
  'scripts',
];
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx']);

const SKIP_DIRECTORIES = new Set([
  'node_modules',
  '__tests__',
  '.next',
  'dist',
  'build',
  'coverage',
]);

const APP_FLAG_CALL_REGEX =
  /\b(?:useAppFlag|useFeatureFlag|getAppFlagValue)\(\s*['"`]([A-Z0-9_]+)['"`]/g;
const EXP_ROUTE_IMPORT_REGEX =
  /\b(?:import|export)\b[\s\S]*?\bfrom\s*['"]@\/app\/exp(?:\/|['"])|\bimport\s*\(\s*['"]@\/app\/exp(?:\/|['"])/;

/** Stable package root resolved from this test file's location. */
const TEST_FILE_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(TEST_FILE_DIR, '../../..');
const REPO_ROOT = path.resolve(WEB_ROOT, '../..');

/**
 * Recursively collect source files from the given root directory, skipping
 * common generated/build folders to keep CI fast.
 */
function collectSourceFiles(rootDir: string): string[] {
  const files: string[] = [];

  function walk(currentPath: string): void {
    for (const entry of readdirSync(currentPath, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      if (SKIP_DIRECTORIES.has(entry.name)) continue;

      const fullPath = path.join(currentPath, entry.name);

      if (entry.isDirectory()) {
        walk(fullPath);
        continue;
      }

      if (SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
        files.push(fullPath);
      }
    }
  }

  for (const dir of SOURCE_DIRECTORIES) {
    const absoluteDir = path.join(rootDir, dir);
    if (!existsSync(absoluteDir)) continue;
    walk(absoluteDir);
  }

  return files;
}

interface SourceFile {
  readonly absolutePath: string;
  readonly relativePath: string;
  readonly source: string;
}

/** Read the source tree once; every registry assertion reuses this snapshot. */
function collectSourceCorpus(rootDir: string): SourceFile[] {
  return collectSourceFiles(rootDir).map(absolutePath => ({
    absolutePath,
    relativePath: path.relative(rootDir, absolutePath),
    source: readFileSync(absolutePath, 'utf8'),
  }));
}

const SOURCE_CORPUS = collectSourceCorpus(WEB_ROOT);

function readRepoFile(relativePath: string): string {
  return readFileSync(path.join(REPO_ROOT, relativePath), 'utf8');
}

describe('feature flag registry integrity', () => {
  it('keeps runtime app flags default-on for internal v1 access', () => {
    // RELEASE_PLAN_DEMO is off in production; dev/preview turns it on in getAppFlagValue.
    // CREATOR_FINANCE is a release-blocking gate that stays dark until the
    // JOV-4621 privacy/correctness matrix is certified.
    const defaultsExcludingRolloutGates = Object.entries(APP_FLAG_DEFAULTS)
      .filter(
        ([name]) =>
          ![
            'YOUTUBE_WORKSPACE_NAV',
            'JOVIE_WORK_NAV',
            'PROFILE_SEARCH_MONITORING',
            'PAID_WELCOME_EMAIL',
            'CREATOR_FINANCE',
            'RELEASE_PLAN_DEMO',
            'VISIBILITY_AUDIT_OFFER',
            'OUTBOUND_DOGFOOD_GATE',
            'OUTBOUND_COLD_DRAFTS',
            'KIT_LIBRARY',
          ].includes(name)
      )
      .map(([, value]) => value);
    expect(defaultsExcludingRolloutGates.every(Boolean)).toBe(true);
    // These Cmd-K workspace doors remain off pending navigation approval.
    expect(APP_FLAG_DEFAULTS.YOUTUBE_WORKSPACE_NAV).toBe(false);
    expect(APP_FLAG_DEFAULTS.JOVIE_WORK_NAV).toBe(false);
    expect(APP_FLAG_DEFAULTS.PROFILE_SEARCH_MONITORING).toBe(false);
    expect(APP_FLAG_DEFAULTS.PAID_WELCOME_EMAIL).toBe(false);
    expect(APP_FLAG_DEFAULTS.CREATOR_FINANCE).toBe(false);
    expect(APP_FLAG_DEFAULTS.RELEASE_PLAN_DEMO).toBe(false);
    expect(APP_FLAG_DEFAULTS.VISIBILITY_AUDIT_OFFER).toBe(false);
    expect(APP_FLAG_DEFAULTS.OUTBOUND_DOGFOOD_GATE).toBe(false);
    expect(APP_FLAG_DEFAULTS.OUTBOUND_COLD_DRAFTS).toBe(false);
    expect(APP_FLAG_DEFAULTS.KIT_LIBRARY).toBe(false);
  });

  it('keeps all runtime app-flag references registered', () => {
    const registeredFlags = new Set<string>(Object.keys(APP_FLAG_KEYS));
    const discoveredFlags = new Set<string>();

    for (const { source } of SOURCE_CORPUS) {
      const matches = source.matchAll(APP_FLAG_CALL_REGEX);

      for (const [, flag] of matches) {
        discoveredFlags.add(flag);
      }
    }

    const unregisteredFlags = [...discoveredFlags]
      .filter(flag => !registeredFlags.has(flag))
      .sort();

    expect(unregisteredFlags).toEqual([]);
  });

  it('does not include API chat-specific feature flags in the registry', () => {
    const allowedChatEntries = new Set<string>([
      // CHAT_JANK_MONITOR is a legitimate app-level instrumentation flag backed
      // by a Statsig gate; it is not an API-chat-only flag.
      'CHAT_JANK_MONITOR',
      LEGACY_STATSIG_GATE_KEYS.CHAT_JANK_MONITOR,
    ]);
    const chatFlagsInKeys = Object.keys(LEGACY_STATSIG_GATE_KEYS).filter(
      key => /chat/i.test(key) && !allowedChatEntries.has(key)
    );
    const chatFlagsInValues = Object.values(LEGACY_STATSIG_GATE_KEYS).filter(
      flag => /chat/i.test(flag) && !allowedChatEntries.has(flag)
    );

    expect([...chatFlagsInKeys, ...chatFlagsInValues]).toEqual([]);
  });

  it('keeps retired product and design rollout gates out of every runtime contract', () => {
    const retiredFlags = [
      'INBOX_HOME',
      'PROFILES_WORKSPACE',
      'DESIGN_V1',
      'SHELL_CHAT_V1',
      'DESIGN_V1_RELEASES',
      'DESIGN_V1_TASKS',
      'DESIGN_V1_CHAT_ENTITIES',
      'DESIGN_V1_LYRICS',
      'DESIGN_V1_LIBRARY',
      'DESIGN_V1_AUTH',
      'DESIGN_V1_ONBOARDING',
    ];

    for (const flagName of retiredFlags) {
      expect(APP_FLAG_DEFAULTS).not.toHaveProperty(flagName);
      expect(APP_FLAG_KEYS).not.toHaveProperty(flagName);
      expect(APP_FLAG_TO_STATSIG_GATE).not.toHaveProperty(flagName);
      expect(LEGACY_STATSIG_GATE_KEYS).not.toHaveProperty(flagName);
      expect([...LOCAL_DEFAULT_ONLY_FLAGS]).not.toContain(flagName);

      const productionReferences = SOURCE_CORPUS.filter(
        ({ source, relativePath }) =>
          !/\.(?:test|spec)\.[jt]sx?$/.test(relativePath) &&
          source.includes(flagName)
      ).map(({ relativePath }) => relativePath);
      expect(productionReferences).toEqual([]);
    }

    for (const retiredShellMarker of [
      'shellChatV1',
      'data-shell-design',
      'data-design-v1-auth',
    ]) {
      const productionReferences = SOURCE_CORPUS.filter(({ source }) =>
        source.includes(retiredShellMarker)
      ).map(({ relativePath }) => relativePath);
      expect(productionReferences).toEqual([]);
    }
  });

  it('keeps Statsig docs aligned with runtime gate keys', () => {
    const docs = readRepoFile('docs/STATSIG_FEATURE_GATES.md');
    const runtimeGateKeys = new Set(Object.values(APP_FLAG_TO_STATSIG_GATE));

    for (const gateKey of runtimeGateKeys) {
      expect(docs).toContain(`\`${gateKey}\``);
    }

    expect(docs).toContain('`ai_chat_disabled`');
    expect(docs).toContain('`ai_chat_force_light`');
    expect(docs).toContain('`profile_alert_optin_cta_variant`');
  });

  it('documents the server-only Statsig environment contract', () => {
    const checkedFiles = [
      'README.md',
      'docs/env.md',
      '.github/workflows/ci.yml',
    ];
    const staleEnvNames = [
      'NEXT_PUBLIC_STATSIG_CLIENT_KEY',
      'STATSIG_SERVER_API_KEY',
      'STATSIG_SERVER_SECRET_KEY',
    ];

    for (const relativePath of checkedFiles) {
      const contents = readRepoFile(relativePath);
      for (const envName of staleEnvNames) {
        expect(contents).not.toContain(envName);
      }
    }

    expect(readRepoFile('README.md')).toContain('STATSIG_SERVER_SECRET');
    expect(readRepoFile('docs/env.md')).toContain('STATSIG_SERVER_SECRET');
  });

  it('forbids legacy feature-flags imports outside lib/flags', () => {
    const legacyImportRegex = /from ['"]@\/lib\/feature-flags(?:\/|['"])/;

    const violations = SOURCE_CORPUS.filter(({ source }) =>
      legacyImportRegex.test(source)
    )
      .map(({ relativePath }) => relativePath)
      .sort();

    expect(violations).toEqual([]);
  });

  it('keeps experimental route modules out of production source', () => {
    const violations = SOURCE_CORPUS.filter(
      ({ absolutePath }) =>
        !absolutePath.includes(`${path.sep}app${path.sep}exp${path.sep}`)
    )
      .filter(({ source }) => EXP_ROUTE_IMPORT_REGEX.test(source))
      .map(({ relativePath }) => relativePath)
      .sort();

    expect(violations).toEqual([]);
  });
});
