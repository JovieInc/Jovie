import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';
import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { ChatMarkdown } from '@/components/jovie/components/ChatMarkdown';
import { CHAT_STREAM_THROTTLE_MS, observeStream } from '@/lib/chat/stream-jank';

let sent = 0;
let firstByte = 0;
let monitor: ReturnType<typeof observeStream>;
const frames: number[] = [];
let previous = 0;
function frame(now: number) {
  if (previous) frames.push(now - previous);
  previous = now;
  requestAnimationFrame(frame);
}

const transport = new DefaultChatTransport({
  fetch: async () => {
    await new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    );
    const body = new ReadableStream({
      async start(controller) {
        const encoder = new TextEncoder();
        function send(chunk: unknown) {
          controller.enqueue(
            encoder.encode('data: ' + JSON.stringify(chunk) + '\n\n')
          );
        }
        firstByte = performance.now();
        requestAnimationFrame(frame);
        monitor = observeStream(sent, sample => {
          frames.sort((a, b) => a - b);
          Object.assign(globalThis, {
            chatResult: {
              ...sample,
              byteToWord:
                sample.first_word_ms === null
                  ? null
                  : sample.first_word_ms - (firstByte - sent),
              frames: frames.length,
              p95: frames[Math.ceil(frames.length * 0.95) - 1],
            },
          });
        });
        send({ type: 'start' });
        send({ type: 'text-start', id: '1' });
        for (const delta of 'Here is **the plan** for your release. '
          .repeat(8)
          .split(' ')) {
          send({ type: 'text-delta', id: '1', delta: delta + ' ' });
          await new Promise(resolve => setTimeout(resolve, 22));
        }
        send({ type: 'text-end', id: '1' });
        send({ type: 'finish' });
        controller.close();
      },
    });
    return new Response(body, {
      headers: {
        'Content-Type': 'text/event-stream',
        'x-vercel-ai-ui-message-stream': 'v1',
      },
    });
  },
});

function ChatStream() {
  const { sendMessage, messages, status } = useChat({
    transport,
    experimental_throttle: CHAT_STREAM_THROTTLE_MS,
    onFinish: () => monitor?.finish(),
  });
  useEffect(() => {
    sent = performance.now();
    void sendMessage({ text: 'Test' });
  }, [sendMessage]);
  const text = messages
    .find(m => m.role === 'assistant')
    ?.parts.find(p => p.type === 'text')?.text;
  return (
    <div data-testid='chat-message-scroll' style={{ width: 420 }}>
      <div data-role='assistant' data-message-id='reply'>
        {text && (
          <div data-testid='chat-message-reply'>
            <ChatMarkdown content={text} isStreaming={status === 'streaming'} />
          </div>
        )}
      </div>
    </div>
  );
}
createRoot(document.body).render(<ChatStream />);
