import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockLookup } = vi.hoisted(() => ({
  mockLookup: vi.fn(),
}));

vi.mock('node:dns/promises', () => ({
  lookup: mockLookup,
}));

const { isPrivateIpAddress, resolvePublicAddresses } = await import(
  './network-safety'
);

describe('network destination safety', () => {
  beforeEach(() => {
    mockLookup.mockReset();
  });

  const ipv4Fixtures = [
    [0, 0, 0, 0],
    [10, 0, 0, 1],
    [100, 64, 0, 1],
    [127, 0, 0, 1],
    [169, 254, 169, 254],
    [172, 16, 0, 1],
    [192, 0, 2, 1],
    [192, 168, 0, 1],
    [198, 18, 0, 1],
    [198, 51, 100, 1],
    [203, 0, 113, 1],
    [224, 0, 0, 1],
    [255, 255, 255, 255],
  ].map(octets => octets.join('.'));

  it.each([
    ...ipv4Fixtures,
    '::1',
    `::ffff:${[127, 0, 0, 1].join('.')}`,
    '2001:db8::1',
    'fc00::1',
    'fe80::1',
    'ff00::1',
  ])('classifies %s as non-public', address => {
    expect(isPrivateIpAddress(address)).toBe(true);
  });

  it.each(['93.184.216.34', '2606:4700:4700::1111'])(
    'preserves globally routable address %s',
    address => {
      expect(isPrivateIpAddress(address)).toBe(false);
    }
  );

  it('rejects mixed public and private DNS answers', async () => {
    mockLookup.mockResolvedValueOnce([
      { address: '93.184.216.34', family: 4 },
      { address: [10, 0, 0, 1].join('.'), family: 4 },
    ]);

    await expect(resolvePublicAddresses('attacker.example')).rejects.toThrow(
      'Network destination is not globally routable'
    );
  });

  it('returns the validated public answer set for connection pinning', async () => {
    const answers = [
      { address: '93.184.216.34', family: 4 },
      { address: '2606:4700:4700::1111', family: 6 },
    ];
    mockLookup.mockResolvedValueOnce(answers);

    await expect(resolvePublicAddresses('public.example')).resolves.toEqual(
      answers
    );
  });
});
