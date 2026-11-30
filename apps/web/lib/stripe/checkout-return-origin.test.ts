import { describe, expect, it } from 'vitest';
import { checkoutReturnOrigin } from './checkout-return-origin';

const canonical = 'https://staging.jov.ie';
const deployment = 'jovie-exact123-jovie.vercel.app';
const preview = {
  VERCEL_ENV: 'preview',
  VERCEL_URL: deployment,
  STRIPE_SECRET_KEY: 'sk_test_fixture',
};

describe('Checkout return origin', () => {
  it('keeps a TEST Checkout on its exact immutable Preview deployment', () => {
    expect(
      checkoutReturnOrigin(
        `https://${deployment}/api/stripe/checkout`,
        canonical,
        preview
      )
    ).toBe(`https://${deployment}`);
  });
  for (const url of [
    'https://evil.example/api/stripe/checkout',
    'https://other-preview.vercel.app/api/stripe/checkout',
    `https://${deployment}.evil.example/api/stripe/checkout`,
    `http://${deployment}/api/stripe/checkout`,
    `https://${deployment}:444/api/stripe/checkout`,
    `https://attacker@${deployment}/api/stripe/checkout`,
    'not a url',
  ]) {
    it(`keeps canonical origin for an untrusted request ${url}`, () => {
      expect(checkoutReturnOrigin(url, canonical, preview)).toBe(canonical);
    });
  }
  it('never changes production or live-money return URLs', () => {
    expect(
      checkoutReturnOrigin(
        `https://${deployment}/api/stripe/checkout`,
        'https://jov.ie',
        { ...preview, VERCEL_ENV: 'production' }
      )
    ).toBe('https://jov.ie');
    expect(
      checkoutReturnOrigin(
        `https://${deployment}/api/stripe/checkout`,
        canonical,
        { ...preview, STRIPE_SECRET_KEY: 'sk_live_fixture' }
      )
    ).toBe(canonical);
  });
  it('fails closed without exact runtime deployment custody', () => {
    expect(
      checkoutReturnOrigin(
        `https://${deployment}/api/stripe/checkout`,
        canonical,
        { ...preview, VERCEL_URL: undefined }
      )
    ).toBe(canonical);
    expect(
      checkoutReturnOrigin(
        `https://${deployment}/api/stripe/checkout`,
        canonical,
        { ...preview, VERCEL_URL: '*.vercel.app' }
      )
    ).toBe(canonical);
  });
});
