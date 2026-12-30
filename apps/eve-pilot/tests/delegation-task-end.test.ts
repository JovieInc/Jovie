import { MockLanguageModelV3 } from 'ai/test';
import { createAgent } from 'eve/experimental/agent';
import { agent as agentTool } from 'eve/tools/agent';
import { afterEach, describe, expect, it } from 'vitest';

const usage = {
  inputTokens: { total: 8, noCache: 8, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 8, text: 8, reasoning: 0 },
};

type GenerateResult = {
  content: Array<
    | { type: 'text'; text: string }
    | {
        type: 'tool-call';
        toolCallId: string;
        toolName: string;
        input: string;
      }
  >;
  finishReason: { unified: string; raw: string };
  usage: typeof usage;
  warnings: never[];
};

type StreamOptions = {
  prompt?: Array<{
    role?: string;
    content?: string | Array<{ type?: string; text?: string }>;
  }>;
  abortSignal?: AbortSignal;
};

function textResult(text: string): GenerateResult {
  return {
    content: [{ type: 'text', text }],
    finishReason: { unified: 'stop', raw: 'stop' },
    usage,
    warnings: [],
  };
}

function toolCallResult(toolCallId: string, input: unknown): GenerateResult {
  return {
    content: [
      {
        type: 'tool-call',
        toolCallId,
        toolName: 'agent',
        input: JSON.stringify(input),
      },
    ],
    finishReason: { unified: 'tool-calls', raw: 'tool-calls' },
    usage,
    warnings: [],
  };
}

function streamFromGenerate(result: GenerateResult) {
  return {
    stream: new ReadableStream({
      start(controller) {
        controller.enqueue({ type: 'stream-start', warnings: [] });
        for (const part of result.content) {
          if (part.type === 'text') {
            controller.enqueue({ type: 'text-start', id: 't1' });
            controller.enqueue({
              type: 'text-delta',
              id: 't1',
              delta: part.text,
            });
            controller.enqueue({ type: 'text-end', id: 't1' });
          } else {
            controller.enqueue({
              type: 'tool-call',
              toolCallId: part.toolCallId,
              toolName: part.toolName,
              input: part.input,
            });
          }
        }
        controller.enqueue({
          type: 'finish',
          finishReason: result.finishReason,
          usage: result.usage,
        });
        controller.close();
      },
    }),
  };
}

function lastUserText(options: StreamOptions | undefined) {
  const prompt = options?.prompt ?? [];
  for (let i = prompt.length - 1; i >= 0; i -= 1) {
    const message = prompt[i];
    if (message?.role !== 'user') continue;
    if (typeof message.content === 'string') return message.content;
    if (Array.isArray(message.content)) {
      return message.content
        .filter(part => part.type === 'text')
        .map(part => part.text ?? '')
        .join('');
    }
  }
  return '';
}

async function collectEvents(session: {
  stream: (options?: { follow?: boolean }) => AsyncIterable<{
    type: string;
    data: Record<string, unknown>;
  }>;
}) {
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  for await (const event of session.stream({ follow: false })) {
    events.push(event);
  }
  return events;
}

function taskEvents(
  events: Array<{ type: string; data: Record<string, unknown> }>
) {
  return events.filter(
    event =>
      event.type === 'task.started' ||
      event.type === 'task.ended' ||
      event.type === 'call.settled'
  );
}

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('eve 1.31.0 multi-turn delegation ending', () => {
  it('ends a failed continuation and does not keep the child running', async () => {
    globalThis.fetch = async url => {
      throw new Error(`unexpected fetch ${String(url)}`);
    };

    let parentCalls = 0;
    let childCalls = 0;
    let taskId = 'pending';

    const model = new MockLanguageModelV3({
      provider: 'mock',
      modelId: 'shared',
      doGenerate: async options => next(options as StreamOptions),
      doStream: async options =>
        streamFromGenerate(await next(options as StreamOptions)),
    });

    async function next(options: StreamOptions) {
      const text = lastUserText(options);
      const isChild =
        text.includes('look this up') ||
        text.includes('continue child') ||
        text.includes('CHILD:');
      if (isChild) {
        childCalls += 1;
        if (childCalls === 1) return textResult('CHILD: first answer');
        throw new Error('child model failed');
      }

      parentCalls += 1;
      if (parentCalls === 1) {
        return toolCallResult('call-agent-1', { message: 'look this up' });
      }
      if (parentCalls === 2) return textResult('parent first');
      if (parentCalls === 3) {
        return toolCallResult('call-agent-2', {
          message: 'continue child',
          taskId,
        });
      }
      if (parentCalls === 4) return textResult('parent second');
      if (parentCalls === 5) {
        return toolCallResult('call-agent-3', {
          message: 'continue child again',
          taskId,
        });
      }
      return textResult('parent third');
    }

    const agent = createAgent({
      model,
      modelContextWindowTokens: 32_000,
      defaultTools: false,
      instructions: 'Use the agent tool to delegate.',
      tools: { agent: agentTool() },
    });

    try {
      const session = agent.session('delegation-fail');
      const first = await session.send('Please delegate.');
      await first.result();
      const afterFirst = await collectEvents(session);
      const started = afterFirst.find(event => event.type === 'task.started');
      expect(started?.data.taskId).toEqual(expect.any(String));
      taskId = String(started?.data.taskId);
      expect(
        afterFirst.some(
          event => event.type === 'task.ended' && event.data.taskId === taskId
        )
      ).toBe(false);

      const second = await session.send('Continue the child.');
      await second.result();
      const afterSecond = await collectEvents(session);
      const ended = afterSecond.find(
        event => event.type === 'task.ended' && event.data.taskId === taskId
      );
      expect(ended?.data.outcome).toBe('failed');
      const failedCall = afterSecond.find(
        event =>
          event.type === 'call.settled' && event.data.callId === 'call-agent-2'
      );
      expect(failedCall?.data.outcome).toBe('failed');
      expect(JSON.stringify(failedCall?.data.error)).toContain(
        'This task has ended'
      );
      expect(childCalls).toBe(2);

      const third = await session.send('Try the ended child again.');
      await third.result();
      const afterThird = await collectEvents(session);
      expect(childCalls).toBe(2);
      expect(
        afterThird.filter(
          event => event.type === 'task.ended' && event.data.taskId === taskId
        )
      ).toHaveLength(1);
      expect(
        taskEvents(afterThird).some(
          event => event.type === 'task.started' && event.data.taskId === taskId
        )
      ).toBe(true);
    } finally {
      await agent.close();
    }
  }, 20_000);

  it('ends a cancelled continuation and does not keep the child running', async () => {
    globalThis.fetch = async url => {
      throw new Error(`unexpected fetch ${String(url)}`);
    };

    let parentCalls = 0;
    let childCalls = 0;
    let childAborted = false;
    let taskId = 'pending';

    const model = new MockLanguageModelV3({
      provider: 'mock',
      modelId: 'shared',
      doGenerate: async options => next(options as StreamOptions),
      doStream: async options =>
        streamFromGenerate(await next(options as StreamOptions)),
    });

    async function next(options: StreamOptions) {
      const text = lastUserText(options);
      const isChild =
        text.includes('look this up') ||
        text.includes('continue child') ||
        text.includes('CHILD:');
      if (isChild) {
        childCalls += 1;
        if (childCalls === 1) return textResult('CHILD: first answer');
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, 15_000);
          options.abortSignal?.addEventListener('abort', () => {
            childAborted = true;
            clearTimeout(timer);
            reject(options.abortSignal?.reason ?? new Error('aborted'));
          });
        });
        return textResult('CHILD: late');
      }

      parentCalls += 1;
      if (parentCalls === 1) {
        return toolCallResult('call-agent-1', { message: 'look this up' });
      }
      if (parentCalls === 2) return textResult('parent first');
      if (parentCalls === 3) {
        return toolCallResult('call-agent-2', {
          message: 'continue child',
          taskId,
        });
      }
      return textResult('parent second');
    }

    const agent = createAgent({
      model,
      modelContextWindowTokens: 32_000,
      defaultTools: false,
      instructions: 'Use the agent tool to delegate.',
      tools: { agent: agentTool() },
    });

    try {
      const session = agent.session('delegation-cancel');
      const first = await session.send('Please delegate.');
      await first.result();
      const afterFirst = await collectEvents(session);
      const started = afterFirst.find(event => event.type === 'task.started');
      expect(started?.data.taskId).toEqual(expect.any(String));
      taskId = String(started?.data.taskId);

      const second = await session.send('Continue the child.');
      const startedAt = Date.now();
      while (childCalls < 2 && Date.now() - startedAt < 5_000) {
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      expect(childCalls).toBe(2);
      await session.cancel();
      await second.result();

      const afterCancel = await collectEvents(session);
      const ended = afterCancel.find(
        event => event.type === 'task.ended' && event.data.taskId === taskId
      );
      expect(ended?.data.outcome).toBe('cancelled');
      const cancelledCall = afterCancel.find(
        event =>
          event.type === 'call.settled' && event.data.callId === 'call-agent-2'
      );
      expect(cancelledCall?.data.outcome).toBe('interrupted');
      expect(childAborted).toBe(true);

      await new Promise(resolve => setTimeout(resolve, 250));
      expect(childCalls).toBe(2);
      expect(
        afterCancel.filter(
          event => event.type === 'task.ended' && event.data.taskId === taskId
        )
      ).toHaveLength(1);
    } finally {
      await agent.close();
    }
  }, 20_000);
});
