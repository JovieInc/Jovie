import { describe, expect, it, vi } from 'vitest';
import {
  isPrivateHostname,
  isPrivateIpAddress as serverCheck,
} from '@/lib/ingestion/avatar/network-safety';
import { validateSocialLinkUrl } from '@/lib/utils/url-validation';
import { safeHttpUrlSchema } from '@/lib/validation/schemas/base';
import { isPrivateIpAddress as sharedCheck } from './url-safety';

const lookup = vi.hoisted(() => vi.fn());
vi.mock('node:dns/promises', () => ({ lookup }));

describe.each([
  ['shared', sharedCheck],
  ['server', serverCheck],
] as const)('%s public address policy', (_, check) => {
  it.each([
    [10, 0, 0, 1],
    [127, 0, 0, 1],
    [172, 16, 0, 1],
    [192, 168, 0, 1],
  ])('excludes both literal forms of %i.%i.%i.%i', (...octets) => {
    const address = octets.join('.');
    expect(check(address)).toBe(true);
    expect(check(`::ffff:${address}`)).toBe(true);
  });

  it.each([
    '0.0.0.0',
    '100.64.0.1',
    '100.127.255.255',
    '169.254.0.1',
    '192.0.0.8',
    '192.0.2.1',
    '192.88.99.1',
    '198.18.0.1',
    '198.19.255.255',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '239.255.255.255',
    '240.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::abcd',
    '::ffff:7f00:1',
    '::ffff:a00:1',
    '[::FFFF:7F00:1]',
    '0:0:0:0:0:ffff:0a00:0001',
    '64:ff9b::a9fe:a9fe',
    '64:ff9b:1::1',
    '100::1',
    '2001:2::1',
    '2001:db8::1',
    '[2001:db8::1]',
    '3fff:fff::1',
    '2002:0a00:0001::1',
    '2001:0:4136:e378:8000:63bf:f5ff:fffe',
    '4000::1',
    'fc00::1',
    'fdff::1',
    'fe80::1',
    'fe90::1',
    'fe90::1%en0.1',
    'febf::1',
    'fec0::1',
    'ff02::1',
    'ffff::1',
  ])('excludes %s', address => {
    expect(check(address)).toBe(true);
  });

  it.each([
    '8.8.8.8',
    '1.1.1.1',
    '100.63.255.255',
    '100.128.0.1',
    '198.20.0.1',
    '2001:4860:4860::8888',
    '[2606:4700:4700::1111]',
    '2a00:1450:4001::1',
  ])('allows public unicast %s', address => {
    expect(check(address)).toBe(false);
  });

  it.each(['example.org', 'localhost', 'feed.example', '123', ''])(
    'leaves non-address %s for hostname validation',
    host => {
      expect(check(host)).toBe(false);
    }
  );
});

it('requires every resolved address to be public', async () => {
  lookup
    .mockResolvedValueOnce([{ address: '8.8.8.8' }, { address: 'fe90::1' }])
    .mockResolvedValueOnce([{ address: '2001:4860:4860::8888' }]);
  await expect(isPrivateHostname('mixed.example')).resolves.toBe(true);
  await expect(isPrivateHostname('public.example')).resolves.toBe(false);
});

it.each([
  ['https://[::ffff:127.0.0.1]/', false],
  ['https://[2001:db8::1]/', false],
  ['https://100.64.0.1/', false],
  ['https://[2606:4700:4700::1111]/', true],
  ['https://example.org/', true],
] as const)('applies one policy to %s', (url, allowed) => {
  expect(validateSocialLinkUrl(url).valid).toBe(allowed);
  expect(safeHttpUrlSchema.safeParse(url).success).toBe(allowed);
});
