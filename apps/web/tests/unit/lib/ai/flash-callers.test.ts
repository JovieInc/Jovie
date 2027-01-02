import { beforeEach, expect, it, vi } from 'vitest';
import { generateText } from '@/lib/ai/sdk';
import { CHAT_MODEL_LIGHT } from '@/lib/constants/ai-models';
import { summarizeInterview } from '@/lib/interviews/summarize';
import { classifyTaskCluster } from '@/lib/release-tasks/classify-task-cluster';

vi.mock('@/lib/ai/sdk', () => ({
  gateway: (model: string) => model,
  generateText: vi.fn(),
}));

vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));

const callers = [
  ['jovie-interview-summary', () => summarizeInterview([])],
  [
    'jovie-release-task-cluster',
    () =>
      classifyTaskCluster('Pitch to editors', [
        { slug: 'editorial', displayName: 'Editorial' },
      ]),
  ],
] as const;

beforeEach(() => {
  vi.mocked(generateText).mockReset();
  vi.mocked(generateText).mockRejectedValue(new Error('Gateway unavailable'));
});

it.each(callers)(
  'attributes %s on the default Gateway path',
  async (functionId, run) => {
    await Promise.allSettled([run()]);

    expect(generateText).toHaveBeenCalledWith(
      expect.objectContaining({
        model: CHAT_MODEL_LIGHT,
        experimental_telemetry: expect.objectContaining({
          functionId,
          metadata: expect.objectContaining({ accountClass: 'system' }),
        }),
      })
    );
  }
);
