import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatUsageAlert } from '@/components/jovie/components/ChatUsageAlert';
import { fastRender } from '@/tests/utils/fast-render';

const appRoot = resolve(__dirname, '../../..');

const mockUseChatUsageQuery = vi.fn();

vi.mock('@/lib/queries/useChatUsageQuery', () => ({
  useChatUsageQuery: () => mockUseChatUsageQuery(),
}));

describe('ChatUsageAlert', () => {
  beforeEach(() => {
    mockUseChatUsageQuery.mockReset();
  });

  it('keeps ChatUsageAlert as the canonical weekly usage alert owner', () => {
    const chatUsageAlertSource = readFileSync(
      resolve(appRoot, 'components/jovie/components/ChatUsageAlert.tsx'),
      'utf8'
    );

    expect(chatUsageAlertSource).toContain('getChatUsageCopy');
    expect(chatUsageAlertSource).toContain('aiWeeklyMessageLimit');
    expect(chatUsageAlertSource).toContain('useChatUsageQuery');
  });

  it('retains a draft when quota cannot be confirmed', () => {
    mockUseChatUsageQuery.mockReturnValue({ data: null, isError: true });
    const { getByRole } = fastRender(
      <ChatUsageAlert>
        <textarea defaultValue='My draft' />
      </ChatUsageAlert>
    );
    expect(getByRole('textbox')).toHaveValue('My draft');
  });
});
