import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  bothPathMatrix,
  LEDGER_PATH,
  LEGACY_CEILING,
  parseBooleanObject,
  planSweep,
  readDeclaredFlags,
  resolveExpired,
  sanctionedFlagNames,
  validateLedger,
} from '../release-flags.mjs';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const readText = path => readFileSync(join(root, path), 'utf8');
const checkedIn = JSON.parse(readText(LEDGER_PATH));
const DAY = 86_400_000;
const at = date => Date.parse(`${date}T00:00:00Z`);

const holdClasses = checkedIn.holdClasses;
const TEST_FILE = 'apps/web/lib/flags/code-flags.test.ts';

function releaseFlag(overrides = {}) {
  return {
    name: 'TEST_SURFACE_LAUNCH',
    source: 'code',
    kind: 'release',
    owner: 'stream-4',
    surface: 'test-surface',
    issue: 'JOV-17470',
    hold: 'low_confidence_high_blast',
    createdAt: '2026-12-17',
    expiresAt: '2027-01-07',
    gate: { workflow: 'ci.yml' },
    tests: [TEST_FILE],
    ...overrides,
  };
}

function ledgerWith(flags, legacy = []) {
  return {
    schema: 'jovie-release-flags/v1',
    staleAfterDays: 7,
    holdClasses,
    flags,
    legacy,
  };
}

/**
 * @param {any[]} flags
 * @param {{ declared?: Map<string, any>, legacy?: any[], baseLedger?: any }} [options]
 */
function validate(flags, { declared, legacy, baseLedger } = {}) {
  const codeDeclared =
    declared ??
    new Map(
      flags.map(flag => [
        flag.name,
        { source: flag.source, defaultValue: flag.defaultValue ?? false },
      ])
    );
  return validateLedger({
    ledger: ledgerWith(flags, legacy),
    declared: codeDeclared,
    exists: path => existsSync(join(root, path)),
    baseLedger,
  });
}

describe('release flag ledger', () => {
  it('accounts for every flag declared in code', () => {
    const errors = validateLedger({
      ledger: checkedIn,
      declared: readDeclaredFlags(readText),
      exists: path => existsSync(join(root, path)),
    });
    expect(errors).toEqual([]);
  });

  it('holds legacy at or below its shrink-only ceiling', () => {
    expect(checkedIn.legacy.length).toBeLessThanOrEqual(LEGACY_CEILING);
  });

  it('accepts a complete release flag inside its hold class', () => {
    expect(validate([releaseFlag()])).toEqual([]);
  });

  it('deliberate red: rejects a test flag added without an expiry', () => {
    const { expiresAt: _omit, ...noExpiry } = releaseFlag();
    expect(validate([noExpiry]).join('\n')).toMatch(
      /TEST_SURFACE_LAUNCH: expiresAt is required/u
    );
  });

  it('deliberate red: rejects a release flag with no owner or hold class', () => {
    const errors = validate([releaseFlag({ owner: '', hold: undefined })]);
    expect(errors.join('\n')).toMatch(/owner is required/u);
    expect(errors.join('\n')).toMatch(/hold must be one of/u);
  });

  it('deliberate red: rejects an expiry longer than the hold class allows', () => {
    const errors = validate([
      releaseFlag({
        hold: 'high_confidence_low_blast',
        expiresAt: '2026-12-20',
      }),
    ]);
    expect(errors.join('\n')).toMatch(/allows at most 1 day/u);
  });

  it('deliberate red: rejects a flag declared in code with no ledger entry', () => {
    const errors = validateLedger({
      ledger: ledgerWith([]),
      declared: new Map([
        ['NEW_THING', { source: 'code', defaultValue: false }],
      ]),
      exists: () => true,
    });
    expect(errors.join('\n')).toMatch(/NEW_THING \(code flag\) has no entry/u);
  });

  it('deliberate red: rejects a ledger entry whose flag left the code', () => {
    const errors = validate([releaseFlag()], { declared: new Map() });
    expect(errors.join('\n')).toMatch(/not declared in code/u);
  });

  it('deliberate red: rejects an app-flag release flag and a missing gate or test', () => {
    const errors = validate([
      releaseFlag({
        source: 'app',
        gate: { workflow: 'nope.yml' },
        tests: ['apps/web/missing.test.ts'],
      }),
    ]);
    const text = errors.join('\n');
    expect(text).toMatch(/release flags are code flags/u);
    expect(text).toMatch(/gate workflow .*nope\.yml does not exist/u);
    expect(text).toMatch(/missing\.test\.ts does not exist/u);
  });

  it('deliberate red: rejects growing legacy beyond the base ledger', () => {
    const legacy = [
      { name: 'OLD_ONE', source: 'code' },
      { name: 'SNUCK_IN', source: 'code' },
    ];
    const declared = new Map(
      legacy.map(entry => [entry.name, { source: 'code', defaultValue: false }])
    );
    const errors = validate([], {
      declared,
      legacy,
      baseLedger: { legacy: [{ name: 'OLD_ONE', source: 'code' }] },
    });
    expect(errors).toEqual([
      'SNUCK_IN was added to legacy; legacy only shrinks. Declare it in flags[] with full metadata',
    ]);
  });

  it('kill switches default to serving and only roll back, one per surface', () => {
    const killSwitch = (name, defaultValue, rollbackValue) => ({
      name,
      source: 'code',
      kind: 'kill_switch',
      owner: 'stream-1',
      surface: 'signup',
      issue: 'JOV-1',
      rollbackValue,
      defaultValue,
    });
    expect(validate([killSwitch('SIGNUP_CLOSED', false, true)])).toEqual([]);
    const text = validate([
      killSwitch('SIGNUP_CLOSED', false, false),
      killSwitch('SIGNUP_OFF', true, false),
    ]).join('\n');
    expect(text).toMatch(/rollbackValue must differ from the code default/u);
    expect(text).toMatch(/already has kill switch SIGNUP_CLOSED/u);
  });

  it('parses boolean defaults and spreads, ignoring comments', () => {
    const parsed = parseBooleanObject(
      [
        'export const X = {',
        '  // B: true,',
        '  ...OTHER,',
        '  A: true,',
        '  /** C: false */',
        '  D: false,',
        '} as const;',
      ].join('\n'),
      'export const X'
    );
    expect([...parsed.flags]).toEqual([
      ['A', true],
      ['D', false],
    ]);
    expect(parsed.spreads).toEqual(['OTHER']);
  });
});

describe('release flag sweep plan', () => {
  it('removes a flag that served one value to everyone for 7 days', () => {
    const flag = releaseFlag({
      fullRollout: { value: true, since: '2026-12-20' },
    });
    expect(planSweep(ledgerWith([flag]), at('2026-12-26'))).toEqual([]);
    expect(planSweep(ledgerWith([flag]), at('2026-12-27'))).toMatchObject([
      { name: 'TEST_SURFACE_LAUNCH', action: 'remove', value: true },
    ]);
  });

  it('turns an expired flag on when its gate is green, else opens one repair', () => {
    const [item] = planSweep(ledgerWith([releaseFlag()]), at('2027-01-07'));
    expect(item).toMatchObject({ action: 'expired', gateWorkflow: 'ci.yml' });
    expect(resolveExpired(item, 'success')).toMatchObject({
      action: 'remove',
      value: true,
    });
    expect(resolveExpired(item, 'failure')).toMatchObject({ action: 'repair' });
    expect(resolveExpired(item, null).reason).toMatch(/is missing on main/u);
    expect(
      planSweep(ledgerWith([releaseFlag()]), at('2027-01-07') - DAY)
    ).toEqual([]);
  });

  it('sanctions unexpired release flags and kill switches for the launch/core check', () => {
    const ledger = ledgerWith([
      releaseFlag(),
      { name: 'ROLLBACK', kind: 'kill_switch' },
      { name: 'TOOLING', kind: 'internal' },
    ]);
    expect([...sanctionedFlagNames(ledger, at('2027-01-06'))]).toEqual([
      'TEST_SURFACE_LAUNCH',
      'ROLLBACK',
    ]);
    expect([...sanctionedFlagNames(ledger, at('2027-01-07'))]).toEqual([
      'ROLLBACK',
    ]);
  });

  it('lists live release flags for the both-path CI run', () => {
    expect(bothPathMatrix(ledgerWith([releaseFlag()]))).toEqual([
      {
        name: 'TEST_SURFACE_LAUNCH',
        env: 'FEATURE_TEST_SURFACE_LAUNCH',
        tests: [TEST_FILE],
      },
    ]);
  });
});
