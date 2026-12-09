import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LANE_COMMANDS, LANE_GROUPS } from '../../ci-fast-lanes.mjs';
import {
  CHECK_COMMAND,
  DESIGN_EXCEPTION_REGISTRIES,
  evaluateDesignExceptionRegistries,
  exceptionMetadataIssues,
  ISSUE_CODES,
} from '../../design-exception-registry.mjs';

const ROOT = resolve(import.meta.dirname, '../../..');
const BIN = resolve(ROOT, 'scripts/design-exception-registry.mjs');
const NOW = new Date('2026-08-29T12:00:00.000Z');
const DS = 'apps/web/tests/unit/design-system';
const ARBITRARY = `${DS}/arbitrary-values.baseline.json`;
const FAMILY = `${DS}/component-family.baseline.json`;
const BUTTONS = `${DS}/button-surface-classes-remaining.json`;
const FINDINGS = 'scripts/shared-ui-visual-arbitrary.baseline.json';
const SERIF = 'scripts/design-authority-exceptions.json';

const readJson = path => JSON.parse(readFileSync(resolve(ROOT, path), 'utf8'));

function exception(overrides = {}) {
  return {
    path: 'apps/web/app/(home)/page.tsx',
    match: 'font-serif',
    kind: 'ugc',
    owner: '@jovie-design',
    reason: 'Registered UGC serif for a user-authored caption',
    issue: 'JOV-5447',
    expiresOn: '2027-01-01',
    evidence: 'docs/design-system/GOVERNANCE.md',
    ...overrides,
  };
}

function liveMaps() {
  /** @type {Record<string, unknown>} */
  const maps = {};
  for (const spec of DESIGN_EXCEPTION_REGISTRIES) {
    maps[spec.path] = readJson(spec.path);
  }
  return maps;
}

function evaluatePair(candidateOverrides = {}, drop = {}) {
  const base = liveMaps();
  const candidate = liveMaps();
  Object.assign(candidate, candidateOverrides);
  for (const path of drop.base ?? []) delete base[path];
  for (const path of drop.candidate ?? []) delete candidate[path];
  /** @param {Record<string, unknown>} store @param {string} path */
  const read = (store, path) =>
    Object.hasOwn(store, path)
      ? { missing: false, value: store[path] }
      : { missing: true };
  return evaluateDesignExceptionRegistries({
    repoRoot: ROOT,
    now: NOW,
    readCandidate: path => read(candidate, path),
    readBase: (_ref, path) => read(base, path),
    resolveTrustedBase: () =>
      /** @type {{ ok: true, ref: string }} */ ({
        ok: true,
        ref: 'origin/main',
      }),
  });
}

describe('design exception-registry contract (JOV-5447)', () => {
  it.each(
    [
      '2024-1-5',
      '2024/01/05',
      '2026-99-99',
      '2026-02-30',
      '2027-02-29',
      20270101,
      null,
      [],
      {},
    ].map(expiresOn => ({ expiresOn }))
  )(
    'rejects invalid expiry $expiresOn even with a removal condition',
    ({ expiresOn }) => {
      const entry = exception({
        expiresOn,
        removalCondition: 'Remove after the canonical component migration',
      });
      expect(exceptionMetadataIssues(entry, 'exception')).toContain(
        'exception: expiresOn must be a valid date (YYYY-MM-DD)'
      );
      expect(
        evaluatePair({ [SERIF]: { serif: [entry] } }).issues.map(
          item => item.code
        )
      ).toContain(ISSUE_CODES.MISSING_EXCEPTION_METADATA);
    }
  );

  it.each([undefined, '', '2027-01-01', '2028-02-29'])(
    'accepts optional or valid expiry %j with a removal condition',
    expiresOn => {
      expect(
        exceptionMetadataIssues(
          exception({ expiresOn, removalCondition: 'Remove after migration' }),
          'exception'
        )
      ).toEqual([]);
    }
  );

  it('fails closed for every required rejection', () => {
    expect(LANE_GROUPS.remaining).toContain('design-exception-registry');
    expect(CHECK_COMMAND).not.toMatch(/vitest|playwright|e2e/i);
    const family = readJson(FAMILY);
    const findings = readJson(FINDINGS);
    const arbitrary = readJson(ARBITRARY);
    const undocumented = {
      [SERIF]: { serif: [{ path: 'apps/web/app/page.tsx', match: 'Georgia' }] },
    };
    /** @type {[string, Record<string, unknown>?, { base?: string[], candidate?: string[] }?][]} */
    const cases = [
      [
        ISSUE_CODES.MISSING_REGISTRY,
        {},
        { base: [ARBITRARY], candidate: [ARBITRARY] },
      ],
      [ISSUE_CODES.SELF_SEEDED_REGISTRY, {}, { base: [ARBITRARY] }],
      [
        ISSUE_CODES.COUNT_GROWTH,
        { [ARBITRARY]: { ...arbitrary, count: arbitrary.count + 1 } },
      ],
      [
        ISSUE_CODES.SET_GROWTH,
        { [BUTTONS]: { maxRemaining: 0, remaining: ['system-b-chat-button'] } },
      ],
      [
        ISSUE_CODES.COUNT_GROWTH,
        {
          [FAMILY]: {
            ...family,
            counts: { ...family.counts, palette: family.counts.palette + 1 },
          },
        },
      ],
      [
        ISSUE_CODES.MISSING_EXCEPTION_METADATA,
        {
          [FAMILY]: {
            ...family,
            counts: { ...family.counts, newFamily: 3 },
          },
        },
      ],
      [
        ISSUE_CODES.EXPIRED_EXCEPTION,
        {
          [FAMILY]: {
            ...family,
            counts: { ...family.counts, newFamily: 3 },
            exceptions: [
              ...(family.exceptions ?? []),
              {
                key: 'newFamily',
                owner: '@jovie-design',
                reason: 'Seeded measurement ceiling for a new family',
                issue: 'JOV-6777',
                expiresOn: '2026-01-01',
                evidence: 'docs/design-system/GOVERNANCE.md',
              },
            ],
          },
        },
      ],
      [
        ISSUE_CODES.PATH_GROWTH,
        {
          [FAMILY]: {
            ...family,
            allowedEmptyStatePaths: [
              ...family.allowedEmptyStatePaths,
              'components/features/new/NewEmptyState.tsx',
            ],
          },
        },
      ],
      [
        ISSUE_CODES.VALUE_GROWTH,
        {
          [FINDINGS]: {
            ...findings,
            findings: [
              ...findings.findings,
              {
                file: 'packages/ui/atoms/badge.tsx',
                value: 'w-[327px]',
                count: 1,
              },
            ],
          },
        },
      ],
      [ISSUE_CODES.MISSING_EXCEPTION_METADATA, undocumented],
      [ISSUE_CODES.EVIDENCE_FREE_EXCEPTION, undocumented],
      [
        ISSUE_CODES.EXPIRED_EXCEPTION,
        { [SERIF]: { serif: [exception({ expiresOn: '2026-01-01' })] } },
      ],
    ];
    const missingBase = evaluateDesignExceptionRegistries({
      repoRoot: ROOT,
      now: NOW,
      resolveTrustedBase: () => ({
        ok: false,
        ref: null,
        detail: 'trusted base is missing',
      }),
    });
    expect(missingBase.issues.map(item => item.code)).toContain(
      ISSUE_CODES.MISSING_TRUSTED_BASE
    );
    for (const [code, overrides, drop] of cases) {
      const result = evaluatePair(overrides, drop);
      expect(result.ok, code).toBe(false);
      expect(
        result.issues.map(item => item.code),
        code
      ).toContain(code);
    }
  });

  it.each([
    ['arbitrary-radius', ['count']],
    ['spacing-scale', ['conservative', 'count']],
    ['spacing-scale-families', ['conservative', 'perFamily', 'marketing']],
    ['native-spacing-ios', ['surfaces', 'ios', 'conservative']],
    ['native-spacing-desktop', ['surfaces', 'desktop', 'conservative']],
  ])(
    'locks %s ceilings against the trusted base and rejects deletion or self-seeding',
    (id, keys) => {
      const spec = DESIGN_EXCEPTION_REGISTRIES.find(entry => entry.id === id);
      expect(spec).toBeDefined();
      const raised = readJson(spec.path);
      let current = raised;
      for (const key of keys.slice(0, -1)) current = current[key];
      current[keys.at(-1)] += 1;
      const growth = evaluatePair({ [spec.path]: raised });
      expect(growth.issues).toContainEqual(
        expect.objectContaining({
          registry: id,
          code: ISSUE_CODES.COUNT_GROWTH,
        })
      );
      expect(
        evaluatePair({}, { candidate: [spec.path] }).issues.map(
          item => item.code
        )
      ).toContain(ISSUE_CODES.MISSING_REGISTRY);
      expect(
        evaluatePair({}, { base: [spec.path] }).issues.map(item => item.code)
      ).toContain(ISSUE_CODES.SELF_SEEDED_REGISTRY);
    }
  );

  it('locks the source-identity baseline and allowlist against unguarded growth', () => {
    const baselinePath = `${DS}/source-identity.baseline.json`;
    const allowlistPath = `${DS}/source-identity.allowlist.json`;
    const baseline = readJson(baselinePath);
    const allowlist = readJson(allowlistPath);
    const grown = evaluatePair({
      [baselinePath]: {
        ...baseline,
        identities: [...baseline.identities, 'a.tsx\tarbitrary-value\tw-[1px]'],
      },
      [allowlistPath]: {
        ...allowlist,
        identities: [
          ...allowlist.identities,
          { file: 'a.tsx', rule: 'arbitrary-value', value: 'w-[1px]' },
        ],
      },
    });
    for (const registry of ['source-identity', 'source-identity-allowlist'])
      expect(grown.issues).toContainEqual(
        expect.objectContaining({ registry, code: ISSUE_CODES.SET_GROWTH })
      );
    // Pruning, and rewording an existing allowlist reason, are not growth.
    expect(
      evaluatePair({
        [baselinePath]: { ...baseline, identities: [] },
        [allowlistPath]: {
          ...allowlist,
          identities: allowlist.identities
            .slice(1)
            .map(entry => ({ ...entry, reason: 'reworded reason' })),
        },
      }).ok
    ).toBe(true);
  });

  it('passes shrink, unchanged, and complete documented exceptions', () => {
    expect(evaluatePair().ok).toBe(true);
    const arbitrary = readJson(ARBITRARY);
    expect(evaluatePair({ [ARBITRARY]: { ...arbitrary, count: 0 } }).ok).toBe(
      true
    );
    const added = evaluatePair({ [SERIF]: { serif: [exception()] } });
    expect(added.ok, added.issues.map(item => item.detail).join('\n')).toBe(
      true
    );
    const family = readJson(FAMILY);
    const documentedKey = evaluatePair({
      [FAMILY]: {
        ...family,
        counts: { ...family.counts, newFamily: 3 },
        exceptions: [
          ...(family.exceptions ?? []),
          {
            key: 'newFamily',
            owner: '@jovie-design',
            reason: 'Seeded measurement ceiling for a new family',
            issue: 'JOV-6777',
            removalCondition: 'Family converges onto one canonical component',
            evidence: 'docs/design-system/GOVERNANCE.md',
          },
        ],
      },
    });
    expect(
      documentedKey.ok,
      documentedKey.issues.map(item => item.detail).join('\n')
    ).toBe(true);
  });

  it('allows a count-map raise only with a complete declared raises entry', () => {
    const family = readJson(FAMILY);
    const raise = (overrides = {}) => ({
      owner: '@jovie-design',
      reason: 'Seed a new drift-prone family at the real count',
      issue: 'JOV-6841',
      removalCondition: 'Forks migrate onto the canonical owner',
      evidence: 'docs/design-system/GOVERNANCE.md',
      ...overrides,
    });
    const grown = {
      ...family,
      counts: { ...family.counts, palette: family.counts.palette + 1 },
    };
    expect(
      evaluatePair({ [FAMILY]: grown }).issues.map(item => item.code)
    ).toContain(ISSUE_CODES.COUNT_GROWTH);
    expect(
      evaluatePair({
        [FAMILY]: { ...grown, raises: { palette: raise({ owner: '' }) } },
      }).issues.map(item => item.code)
    ).toContain(ISSUE_CODES.COUNT_GROWTH);
    expect(
      evaluatePair({
        [FAMILY]: {
          ...grown,
          raises: { palette: raise({ expiresOn: '2026-01-01' }) },
        },
      }).issues.map(item => item.code)
    ).toContain(ISSUE_CODES.COUNT_GROWTH);
    const approved = evaluatePair({
      [FAMILY]: { ...grown, raises: { palette: raise() } },
    });
    expect(
      approved.ok,
      approved.issues.map(item => item.detail).join('\n')
    ).toBe(true);
  });
});

describe('design exception-registry native ci-fast gate (JOV-5447)', () => {
  it('propagates a validator failure as a nonzero native gate result', () => {
    const fixture = mkdtempSync(join(tmpdir(), 'design-exception-registry-'));
    const git = args =>
      spawnSync('git', args, {
        maxBuffer: 256 * 1024 * 1024,
        cwd: fixture,
        encoding: 'utf8',
      });
    try {
      git(['init', '-b', 'main']);
      git(['config', 'user.email', 'jovie-agent@example.com']);
      git(['config', 'user.name', 'Jovie Agent']);
      for (const spec of DESIGN_EXCEPTION_REGISTRIES) {
        const dest = join(fixture, spec.path);
        mkdirSync(dirname(dest), { recursive: true });
        copyFileSync(resolve(ROOT, spec.path), dest);
      }
      git(['add', '-A']);
      git(['commit', '-m', 'base']);
      const baseSha = git(['rev-parse', 'HEAD']).stdout.trim();
      const live = readJson(ARBITRARY);
      writeFileSync(
        join(fixture, ARBITRARY),
        `${JSON.stringify({ ...live, count: live.count + 5 })}\n`
      );
      git(['add', '-A']);
      git(['commit', '-m', 'raise']);
      git(['update-ref', 'refs/remotes/origin/main', baseSha]);
      const cli = spawnSync(process.execPath, [BIN], {
        cwd: ROOT,
        encoding: 'utf8',
        env: {
          ...process.env,
          GITHUB_EVENT_NAME: 'pull_request',
          GITHUB_BASE_REF: 'main',
          DESIGN_EXCEPTION_REGISTRY_ROOT: fixture,
        },
      });
      expect(cli.status).not.toBe(0);
      expect(`${cli.stdout}${cli.stderr}`).toMatch(/count-growth|FAIL/);
      expect(LANE_COMMANDS['design-exception-registry']).toBe(CHECK_COMMAND);
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });
});
