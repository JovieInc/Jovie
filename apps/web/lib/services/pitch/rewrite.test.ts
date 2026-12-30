import { expect, it } from 'vitest';
import { assertGroundedRewrite, reserveRewrite } from './rewrite';

const source = 'Rain is a slow song. No tour is planned.';
it.each([
  'Rain won a Grammy.',
  'Rain has 92 streams.',
  'Rain is on tour.',
  'Listen at https://fake.invalid',
  'Contact @new',
  'A tour is planned.',
])('refuses invented facts: %s', body => {
  expect(() => assertGroundedRewrite(source, body)).toThrow(/unsupported/i);
});
it('allows a grounded shorter draft', () =>
  expect(() =>
    assertGroundedRewrite(source, 'Rain is a slow song.')
  ).not.toThrow());
it('reserves only six calls', () => {
  expect(reserveRewrite(5)).toBe(6);
  expect(reserveRewrite(6)).toBeNull();
  expect(reserveRewrite(7)).toBeNull();
});
