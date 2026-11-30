import { vi } from 'vitest';

export function claimProfileDbFixtures(
  mockDbSelect: ReturnType<typeof vi.fn>,
  mockDbInsert: ReturnType<typeof vi.fn>,
  mockDbUpdate: ReturnType<typeof vi.fn>
) {
  function setupConversationSelect(
    conversation: { id: string; userId: string | null } | null
  ) {
    const limit = vi.fn().mockResolvedValue(conversation ? [conversation] : []);
    const where = vi.fn().mockReturnValue({ limit });
    const from = vi.fn().mockReturnValue({ where });
    mockDbSelect.mockReturnValueOnce({ from });
  }

  function setupMessageSelect() {
    const orderBy = vi.fn().mockResolvedValue([{ toolCalls: [] }]);
    const where = vi.fn().mockReturnValue({ orderBy });
    const from = vi.fn().mockReturnValue({ where });
    mockDbSelect.mockReturnValueOnce({ from });
  }

  function setupOwnedConversationAndMessages(userId = 'user_1') {
    setupConversationSelect({ id: 'conv_1', userId });
    setupMessageSelect();
  }

  function setupExistingProfileSelect(profile: Record<string, unknown> | null) {
    const limit = vi.fn().mockReturnValue({
      for: vi.fn().mockResolvedValue(profile ? [profile] : []),
    });
    const orderBy = vi.fn().mockReturnValue({ limit });
    const where = vi.fn().mockReturnValue({ orderBy });
    const from = vi.fn().mockReturnValue({ where });
    mockDbSelect.mockReturnValue({ from });
  }

  function queueProfileInsert(
    outcome:
      | { id: string }
      | { error: Error }
      | Array<{ id: string } | { error: Error }>
  ): ReturnType<typeof vi.fn>[] {
    const outcomes = Array.isArray(outcome) ? outcome : [outcome];
    const valueSpies: ReturnType<typeof vi.fn>[] = [];

    for (const current of outcomes) {
      const returning =
        'error' in current
          ? vi.fn().mockRejectedValue(current.error)
          : vi.fn().mockResolvedValue([current]);
      const values = vi.fn().mockReturnValue({ returning });
      valueSpies.push(values);
      mockDbInsert.mockReturnValueOnce({ values });
    }

    return valueSpies;
  }

  function queueProfileUpdate(
    outcome:
      | { id: string }
      | { error: Error }
      | Array<{ id: string } | { error: Error }>
  ): ReturnType<typeof vi.fn>[] {
    const outcomes = Array.isArray(outcome) ? outcome : [outcome];
    const valueSpies: ReturnType<typeof vi.fn>[] = [];

    for (const current of outcomes) {
      const returning =
        'error' in current
          ? vi.fn().mockRejectedValue(current.error)
          : vi.fn().mockResolvedValue([current]);
      const where = vi.fn().mockReturnValue({ returning });
      const set = vi.fn().mockReturnValue({ where });
      valueSpies.push(set);
      mockDbUpdate.mockReturnValueOnce({ set });
    }

    return valueSpies;
  }

  return {
    setupConversationSelect,
    setupOwnedConversationAndMessages,
    setupExistingProfileSelect,
    queueProfileInsert,
    queueProfileUpdate,
  };
}
