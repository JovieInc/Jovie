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
