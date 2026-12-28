import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareResults,
  missingResults,
  staleSwitches,
  validateResults,
} from '../outcome-results.mjs';

const readFile = file =>
  file === 'paid.spec.ts' ? "test('pays', () => { expect(isPro) })" : null;
const proOn = {
  id: 'pro-on',
  promise: 'Pro is on',
  proof: { file: 'paid.spec.ts', reads: 'expect(isPro)' },
};
const email = {
  id: 'receipt-email',
  promise: 'An email confirms the payment',
  gap: 'switched off',
  issue: 'JOV-1',
};
const pay = (results, offSwitches) => ({
  actions: [{ id: 'pay', core: true, checks: [{ test: 'pays' }], results }],
  offSwitches,
});
const off = new Map([['PAID_WELCOME_EMAIL', { defaultValue: false }]]);
const on = new Map([['PAID_WELCOME_EMAIL', { defaultValue: true }]]);
const check = (registry, switches = new Map()) =>
  validateResults(registry, { readFile, switches }).join('\n');

test('replay: "no email" after paying (Dec 26). The switch cannot be added or left off in silence', () => {
  assert.match(
    check(pay([proOn]), off),
    /switch PAID_WELCOME_EMAIL is off: say which promised result it withholds/
  );
  const claimed = {
    ...email,
    gap: undefined,
    proof: { file: 'paid.spec.ts', reads: 'expect(isPro)' },
  };
  const withheld = { PAID_WELCOME_EMAIL: { withholds: 'pay/receipt-email' } };
  assert.match(
    check(pay([proOn, claimed], withheld), off),
    /pay\/receipt-email: counts as proven, but switch PAID_WELCOME_EMAIL is off/
  );
  const honest = pay([proOn, email], withheld);
  assert.equal(check(honest, off), '');
  assert.deepEqual(missingResults(honest), [
    'pay/receipt-email (JOV-1): switched off',
  ]);
});

test('a core action must list its results, and one proof does not cover the rest', () => {
  assert.match(check(pay([])), /action pay: list every result/);
  assert.match(
    check(pay([{ id: 'x', promise: 'x' }])),
    /needs either proof or gap/
  );
  assert.match(
    check(pay([{ ...email, issue: undefined }])),
    /a gap needs the issue/
  );
});

test('a proof quotes the line that reads the result, not a test title', () => {
  const quoting = reads =>
    pay([{ ...proOn, proof: { ...proOn.proof, reads } }]);
  assert.match(
    check(quoting('expect(email)')),
    /nothing in paid.spec.ts reads/
  );
  assert.match(check(quoting('pays')), /a test title proves nothing/);
});

test('a switch names a real promise or a reason, never both', () => {
  const both = { withholds: 'pay/receipt-email', promisedNothing: 'x' };
  assert.match(
    check(pay([email], { PAID_WELCOME_EMAIL: both }), off),
    /not both/
  );
  assert.match(
    check(pay([proOn], { PAID_WELCOME_EMAIL: { withholds: 'pay/x' } }), off),
    /pay\/x is not a promised result/
  );
});

test('a proven result cannot turn into a gap or leave the list', () => {
  const base = pay([proOn, email]);
  assert.deepEqual(compareResults(null, base), []);
  assert.match(
    compareResults(base, pay([{ ...email, id: 'pro-on' }, email])).join(),
    /pay\/pro-on was proven and is now a gap/
  );
  assert.match(
    compareResults(base, pay([proOn])).join(),
    /pay\/receipt-email was dropped/
  );
  assert.deepEqual(compareResults(base, { actions: [] }), []);
});

test('turning a switch on or deleting it only warns, so it never blocks the fix', () => {
  const registry = pay([proOn, email], {
    PAID_WELCOME_EMAIL: { withholds: 'pay/receipt-email' },
  });
  for (const switches of [on, new Map()]) {
    assert.equal(check(registry, switches), '');
    assert.deepEqual(staleSwitches(registry, switches), ['PAID_WELCOME_EMAIL']);
  }
});
