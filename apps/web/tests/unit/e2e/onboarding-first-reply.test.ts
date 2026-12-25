// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readOnboardingSuggestion } from '../../e2e/utils/onboarding-first-reply';

function stream(text: string, handle = 'artist4821', finished = true) {
  const chunks = [
    { type: 'text-delta', id: 'reply', delta: text.slice(0, 10) },
    { type: 'text-delta', id: 'reply', delta: text.slice(10) },
    {
      type: 'tool-output-available',
      toolCallId: 'check',
      output: { action: 'check_handle', handle },
    },
    ...(finished ? [{ type: 'finish', finishReason: 'stop' }] : []),
  ];
  return (
    chunks.map(chunk => 'data: ' + JSON.stringify(chunk) + '\n\n').join('') +
    'data: [DONE]\n\n'
  );
}

describe('Start from scratch first reply', () => {
  it('reads the address proposed by the completed assistant turn', async () => {
    await expect(
      readOnboardingSuggestion(stream('Keep this address?'))
    ).resolves.toBe('artist4821');
  });
  it.each([
    '  ',
    'You have reached your weekly AI message limit',
    'Upgrade to continue',
    'Something went wrong',
  ])('rejects %j even with a handle', async text => {
    await expect(readOnboardingSuggestion(stream(text))).rejects.toThrow();
  });
  it('rejects a loading form without a suggestion or a completed turn', async () => {
    await expect(
      readOnboardingSuggestion(stream('Keep this address?', ''))
    ).rejects.toThrow();
    await expect(
      readOnboardingSuggestion(
        stream('Keep this address?', 'artist4821', false)
      )
    ).rejects.toThrow();
  });
});
