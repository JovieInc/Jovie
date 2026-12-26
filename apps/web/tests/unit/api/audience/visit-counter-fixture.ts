import { type Mock, vi } from 'vitest';

export function mockCounterWrites(
  mockDbSelect: Mock,
  mockWithSystemIngestionSession: Mock,
  profileId: string
): string[] {
  const writes: string[] = [];
  mockDbSelect.mockReturnValue({
    from: vi.fn().mockReturnValue({
      where: vi.fn().mockReturnValue({
        limit: vi.fn().mockResolvedValue([{ id: profileId, isPublic: true }]),
      }),
    }),
  });

  mockWithSystemIngestionSession.mockImplementation(async callback =>
    callback({
      select: vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([]),
          }),
        }),
      }),
      insert: vi.fn().mockReturnValue({
        values: (value: Record<string, unknown>) => {
          if (value.type === 'anonymous') writes.push('audience_member');
          if (value.viewCount === 1) writes.push('view');
          if (value.linkType === 'listen') writes.push('click');
          return {
            onConflictDoUpdate: vi.fn().mockResolvedValue(undefined),
            onConflictDoNothing: () => ({
              returning: async () => [{ id: 'inserted_member' }],
            }),
            returning: async () => [{ id: 'inserted_click' }],
          };
        },
      }),
    })
  );
  return writes;
}

// Platform header values are fictional. The cloud samples come from public CIDRs.
export const visitorCases = [
  ['HeadlessChrome/151.0.0.0', '192.0.2.45', false],
  ['Claude-Agent/1.0', '34.1.208.8', false],
  [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.7778.96 Safari/537.36',
    '20.42.1.25',
    false,
  ],
  [
    'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Mobile Safari/537.36',
    '3.5.140.12',
    false,
  ],
  ['Mobile Safari', '192.0.2.45', true],
  ['VPN Safari', '20.42.1.25', true],
  ['Work Chrome/148.0.0.0', '3.5.140.12', true],
] as const;
