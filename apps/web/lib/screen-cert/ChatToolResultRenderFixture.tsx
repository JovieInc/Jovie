'use client';

import '@/styles/system-b-app.css';

import { CHAT_MESSAGE_CONTENT_SHELL_CLASSNAME } from '@/components/jovie/chat-layout';
import { ChatMessage } from '@/components/jovie/components/ChatMessage';
import { EntityResolutionProvider } from '@/components/jovie/components/EntityResolutionProvider';
import {
  decodeToolEvents,
  encodeToolEvents,
  toolEventToMessagePart,
} from '@/lib/chat/tool-events';
import { PERSISTED_TOOL_OUTPUT_MAX_BYTES } from '@/lib/chat/tool-output-cap';
import { buildRevenueChartCard } from '@/lib/ovie/summer-chart-cards';

const revenueCard = buildRevenueChartCard(
  {
    isAvailable: true,
    mrrUsd: 2500,
    mrrUsd7dAgo: 2000,
    mrrUsd30dAgo: 1250,
    activeSubscribers: 2,
  },
  new Date('2026-11-28T18:00:00.000Z')
);

const revenueToolPart = toolEventToMessagePart({
  schemaVersion: 2,
  toolCallId: 'fixture-revenue-card',
  toolName: 'get_company_metric_chart',
  state: 'succeeded',
  uiHint: 'artifact',
  output: { success: true, summary: revenueCard.title, card: revenueCard },
});

const merchToolParts = decodeToolEvents(
  encodeToolEvents([
    {
      type: 'dynamic-tool',
      toolCallId: 'fixture-merch-batch',
      toolName: 'createMerch',
      state: 'output-available',
      input: {},
      output: {
        success: true,
        generationId: 'fixture-merch-batch',
        diagnostics: 'x'.repeat(PERSISTED_TOOL_OUTPUT_MAX_BYTES),
        designs: [
          {
            id: 'fixture-merch-design',
            option_number: 1,
            design_name: 'Never Say a Word Tee',
            status: 'ready',
            preview_url: '/images/merch/never-say-a-word-tee-mockup.webp',
          },
        ],
      },
    },
  ])
).events.map(toolEventToMessagePart);

const messages = [
  {
    id: 'fixture-chat-user',
    role: 'user',
    parts: [{ type: 'text', text: 'Show me the revenue trend.' }],
  },
  {
    id: 'fixture-chat-assistant',
    role: 'assistant',
    parts: [
      {
        type: 'text',
        text: 'Revenue trend for {% entity kind="profile" id="fixture-creator" /%}.',
      },
      revenueToolPart,
    ],
  },
  {
    id: 'fixture-merch-user',
    role: 'user',
    parts: [{ type: 'text', text: 'Make merch.' }],
  },
  {
    id: 'fixture-merch-assistant',
    role: 'assistant',
    parts: merchToolParts,
  },
] as const;

/** A saved chat turn rendered with synthetic metrics in the reserved route. */
export function ChatToolResultRenderFixture() {
  return (
    <main
      className='min-h-dvh bg-base px-4 py-5 sm:px-5'
      data-testid='chat-tool-result-render-fixture'
    >
      <EntityResolutionProvider
        profileId='fixture-creator'
        ownProfileLabel='Northstar Records'
      >
        <div className={CHAT_MESSAGE_CONTENT_SHELL_CLASSNAME}>
          {messages.map(message => (
            <div key={message.id} className='pb-4'>
              <ChatMessage {...message} skipEntrance />
            </div>
          ))}
        </div>
      </EntityResolutionProvider>
    </main>
  );
}
