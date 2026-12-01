/**
 * Map a Summer turn onto the existing UIMessage SSE used by /api/chat.
 */

import { randomUUID } from 'node:crypto';
import { createUIMessageStream, createUIMessageStreamResponse } from 'ai';
import { captureError } from '@/lib/error-tracking';
import { type OvieTurnTiming, ovieTimingLogLine } from '@/lib/ovie/chat-timing';
import { isSummerOpsCard } from '@/lib/ovie/ops-card';
import {
  type SummerFailureHop,
  summerFailureText,
  summerRetryMode,
} from '@/lib/ovie/summer-failure';
import type { SummerTurnEvent } from '@/lib/ovie/summer-transport';
import { fileSummerTurnRepair } from '@/lib/ovie/summer-turn-repair';
import { logger } from '@/lib/utils/logger';

export async function createSummerAssistantStreamResponse(input: {
  readonly events: AsyncIterable<SummerTurnEvent>;
  readonly requestId: string;
  readonly corsHeaders: Record<string, string>;
  readonly headers?: Record<string, string>;
  readonly metadata?: Record<string, unknown>;
  readonly timing?: OvieTurnTiming;
}): Promise<Response> {
  const messageId = randomUUID();
  const textId = randomUUID();
  const stream = createUIMessageStream({
    execute: async ({ writer }) => {
      let metadata: Record<string, unknown> = { ...input.metadata };
      let hasVisibleContent = false;
      let textStarted = false;
      let timingReported = false;
      let failureState: (SummerTurnEvent & { type: 'state' }) | undefined;
      let terminalState: string | undefined;
      let lastNotice: { text: string; code: string } | undefined;
      writer.write({
        type: 'start',
        messageId,
        ...(Object.keys(metadata).length > 0
          ? { messageMetadata: metadata }
          : {}),
      });
      writer.write({ type: 'start-step' });
      const writeDelta = (delta: string) => {
        if (!textStarted) {
          textStarted = true;
          writer.write({ type: 'text-start', id: textId });
        }
        writer.write({ type: 'text-delta', id: textId, delta });
        if (input.timing && !timingReported) {
          timingReported = true;
          input.timing.markFirstToken();
          const hops = input.timing.snapshot();
          // Transient: lets the browser read connect/first-token ms, never saved.
          writer.write({
            type: 'data-ovie-timing',
            data: hops,
            transient: true,
          });
          const line = ovieTimingLogLine(hops);
          logger.info(line);
          if (!logger.enabled) console.info(line);
        }
      };
      for await (const event of input.events) {
        if (event.type === 'text-delta' && event.text) {
          hasVisibleContent ||= event.text.trim().length > 0;
          writeDelta(event.text);
          continue;
        }
        if (event.type === 'progress') {
          // Transient: shown while it happens, never part of the saved message.
          writer.write({
            type: 'data-summer-progress',
            data: event.progress,
            transient: true,
          });
          continue;
        }
        if (event.type === 'ack') {
          metadata = { ...metadata, summerAck: event.ack };
          continue;
        }
        if (event.type === 'notice') {
          lastNotice = { text: event.text, code: event.code };
          continue;
        }
        if (event.type === 'binding') {
          metadata = {
            ...metadata,
            eveWorkId: event.binding.eveWorkId,
            summerSession: event.binding.summerSessionId,
            correlationId: event.binding.correlationId,
            summerSpeaker: event.binding.speaker,
          };
          continue;
        }
        if (event.type === 'state') {
          metadata = { ...metadata, summerState: event.state };
          terminalState = event.state;
          if (
            [
              'unknown',
              'unavailable',
              'failure',
              'failed_tool',
              'disconnected',
              'unauthorized',
            ].includes(event.state)
          ) {
            failureState ??= event;
          }
          continue;
        }
        if (event.type === 'tool') {
          hasVisibleContent = true;
          metadata = { ...metadata, toolReceipt: event.receipt };
          writer.write({
            type: 'tool-input-available',
            toolCallId: event.receipt.receiptId,
            toolName: event.receipt.tool,
            input: {},
          });
          writer.write({
            type: 'tool-output-available',
            toolCallId: event.receipt.receiptId,
            output: {
              success: event.receipt.ok,
              summary: event.receipt.summary,
              receiptId: event.receipt.receiptId,
              // Structured card payloads ride the tool output so the chat
              // renderer can draw editorial cards/charts (JOV-6708). Anything
              // that fails schema validation is dropped, never rendered.
              ...(isSummerOpsCard(event.receipt.data)
                ? { card: event.receipt.data }
                : {}),
              ...(!event.receipt.ok ? { error: event.receipt.summary } : {}),
            },
          });
        }
      }
      if (textStarted) {
        writer.write({ type: 'text-end', id: textId });
      }
      if (failureState) {
        // Display-only status, not a Summer answer or a durable turn. Keep
        // admission, same-turn recovery and budget checkpoint semantics intact.
        const hop: SummerFailureHop =
          failureState.hop ??
          (failureState.state === 'failure' ||
          failureState.state === 'failed_tool'
            ? 'summer_turn_failed'
            : 'summer_unreachable');
        const admissionCode =
          typeof failureState.admissionCode === 'string' &&
          failureState.admissionCode.trim().length > 0
            ? failureState.admissionCode.trim()
            : undefined;
        const summerFailure = {
          hop,
          retry: summerRetryMode(hop, terminalState),
          ...(admissionCode ? { admissionCode } : {}),
        };
        metadata = {
          ...metadata,
          summerFailure,
        };
        // A founder turn that fails must never be silent: the 2026-10-25 P0
        // (first Home message failed) left no Sentry event to find. Alerts key
        // on this stable message + hop tag.
        void captureError(
          'Summer founder turn failed',
          new Error(
            admissionCode
              ? `summer_turn_failed:${hop}:${admissionCode}`
              : `summer_turn_failed:${hop}`
          ),
          {
            feature: 'ovie-summer',
            hop,
            state: failureState.state,
            requestId: String(metadata.requestId ?? ''),
            hasVisibleContent,
            ...(admissionCode ? { admissionCode } : {}),
          }
        ).catch(() => undefined);
        // And never without a repair: open or refresh one Linear issue per hop.
        void fileSummerTurnRepair({
          hop,
          state: failureState.state,
          requestId: String(metadata.requestId ?? ''),
          environment: process.env.VERCEL_ENV ?? 'local',
          at: new Date(),
        }).catch(() => undefined);
        if (!hasVisibleContent) {
          // Surface a real stream error, not a fake assistant reply: the chat
          // client restores the composer text and offers Retry, and no
          // dead-end bubble is rendered or recorded as an answer.
          writer.write({ type: 'message-metadata', messageMetadata: metadata });
          // The error chunk ends the stream without onFinish, so carry the
          // hop + retry mode on a data part the client can read in onError.
          writer.write({
            type: 'data-summer-failure',
            data: summerFailure,
          });
          writer.write({
            type: 'error',
            errorText: lastNotice?.text ?? summerFailureText(hop),
          });
          return;
        }
      }
      writer.write({ type: 'finish-step' });
      writer.write({
        type: 'finish',
        finishReason: 'stop',
        messageMetadata: metadata,
      });
    },
  });

  return createUIMessageStreamResponse({
    stream,
    headers: {
      ...input.corsHeaders,
      ...input.headers,
      'x-request-id': input.requestId,
    },
  });
}
