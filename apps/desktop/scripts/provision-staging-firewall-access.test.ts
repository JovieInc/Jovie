import { describe, expect, it } from 'vitest';
import {
  buildRule,
  findExistingValue,
  generateAccessValue,
  HEADER,
  KEYCHAIN_SERVICE,
  keychainCommand,
  RULE_NAME,
  redact,
  STAGING_HOST,
} from './provision-staging-firewall-access.mjs';

const VALUE = 'a'.repeat(43);

describe('staging firewall access provisioning', () => {
  it('generates a value the desktop app accepts', () => {
    const v = generateAccessValue();
    expect(v).toMatch(/^[A-Za-z0-9_-]{32,128}$/);
    expect(generateAccessValue()).not.toBe(v);
  });

  it('builds a bypass rule scoped to staging.jov.ie and the header only', () => {
    const rule = buildRule(VALUE);
    expect(rule.action).toEqual({ mitigate: { action: 'bypass' } });
    expect(rule.conditionGroup).toEqual([
      {
        conditions: [
          { type: 'host', op: 'eq', value: STAGING_HOST },
          { type: 'header', op: 'eq', key: HEADER, value: VALUE },
        ],
      },
    ]);
    expect(JSON.stringify(rule)).not.toContain('"jov.ie"');
    expect(() => buildRule('short')).toThrow();
  });

  it('reuses only our exact staging rule', () => {
    const ours = { rules: [buildRule(VALUE)] };
    expect(findExistingValue(ours)).toBe(VALUE);
    const wrongHost = buildRule(VALUE);
    wrongHost.conditionGroup[0].conditions[0].value = 'jov.ie';
    expect(findExistingValue({ rules: [wrongHost] })).toBeNull();
    const notBypass = {
      ...buildRule(VALUE),
      action: { mitigate: { action: 'deny' } },
    };
    expect(findExistingValue({ rules: [notBypass] })).toBeNull();
    const extraCond = buildRule(VALUE);
    extraCond.conditionGroup[0].conditions.push({
      type: 'path',
      op: 'pre',
      value: '/',
    });
    expect(findExistingValue({ rules: [extraCond] })).toBeNull();
    expect(
      findExistingValue({ rules: [{ ...buildRule(VALUE), name: 'other' }] })
    ).toBeNull();
    expect(findExistingValue({})).toBeNull();
    expect(RULE_NAME).toBeTruthy();
  });

  it('never lets the value reach printed text', () => {
    expect(redact(`bad body ${VALUE} here`, VALUE)).toBe(
      'bad body [redacted] here'
    );
    expect(redact('nothing', null)).toBe('nothing');
  });

  it('writes the Keychain item through stdin, not argv', () => {
    const cmd = keychainCommand(VALUE);
    expect(cmd).toBe(
      `add-generic-password -U -s ${KEYCHAIN_SERVICE} -a jovie-staging -w ${VALUE}\n`
    );
    expect(() => keychainCommand('bad value; rm -rf /')).toThrow();
  });
});
