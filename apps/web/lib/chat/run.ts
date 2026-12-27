import {
  convertToModelMessages,
  type LanguageModel,
  type ModelMessage,
  pruneMessages,
  stepCountIs,
  type ToolSet,
  type UIMessage,
} from 'ai';
import {
  type CoreChatHarness,
  type CoreChatHarnessTrace,
  isCoreChatHarnessTrace,
  makeCoreChatResult,
} from '@/lib/agents/core-chat-harness';
import { defaultCoreChatHarness } from '@/lib/agents/eve-agent-adapter';
import {
  buildGatewayRetryChain,
  createRotatingGatewayLanguageModel,
  GATEWAY_BUDGET_EXCEEDED_ERROR_CODE,
  isGatewayBudgetExceededError,
} from '@/lib/ai/gateway-errors';
import { gateway, streamText } from '@/lib/ai/sdk';
import { buildAiTelemetry } from '@/lib/ai/telemetry';
import type { ChatAccountContext } from '@/lib/chat/account-context';
import {
  ATTACHMENT_TRUST_BOUNDARY_PROMPT,
  chatMessagesContainAttachments,
  chatModelsAcceptFileInput,
  describeAttachmentsForTextOnlyModel,
  downloadChatAttachments,
  validateChatMessageParts,
} from '@/lib/chat/attachment-policy';
import { buildCachedSystemMessages } from '@/lib/chat/cached-system-messages';
import { restrictToolsForAttachmentContext } from '@/lib/chat/chat-tool-inventory';
import { copyFloorRepairTransform } from '@/lib/chat/copy-floor-repair';
import {
  buildGroundingFacts,
  wrapStreamResultWithGroundingGuard,
} from '@/lib/chat/grounding-guard';
import { resolveImportBioRestrictedTools } from '@/lib/chat/import-bio-turn-guard';
import { retrieveKnowledgeContext } from '@/lib/chat/knowledge/retrieval';
import { selectKnowledgeContext } from '@/lib/chat/knowledge/router';
import { extractLastUserText } from '@/lib/chat/message-text';
import type { PinnedOpportunityContext } from '@/lib/chat/pinned-opportunity';
import {
  createStaticTextLanguageModel,
  detectSystemPromptLeak,
  isPromptDisclosureRequest,
  PROMPT_DISCLOSURE_REFUSAL,
  sanitizeAssistantResponse,
} from '@/lib/chat/prompt-disclosure-guard';
import { ONBOARDING_SYSTEM_PROMPT } from '@/lib/chat/prompts/onboarding';
import { resolveChatPromptRegistryEntry } from '@/lib/chat/prompts/registry';
import { isReplyChunk, type StreamErrorInfo } from '@/lib/chat/reply-started';
import { modelHistory } from '@/lib/chat/spotify-model-boundary';
import {
  joinSystemPromptParts,
  type SystemPromptParts,
} from '@/lib/chat/system-prompt';
import {
  isChatToolStepCapExhausted,
  resolveChatToolStepLimit,
} from '@/lib/chat/tool-step-limit';
import { assembleAppModeSystemPrompt } from '@/lib/chat/turn-app-prompt';
import type {
  ArtistContext,
  ChatTelemetry,
  ReleaseCatalogMeta,
  ReleaseContext,
} from '@/lib/chat/types';
import {
  prepareWritingPilot,
  recordWritingPilotDraft,
  type WritingPilotDraft,
  type WritingPilotInput,
  type WritingPilotResult,
  writingPilotBounds,
} from '@/lib/chat/writing-pilot';
import {
  CHAT_MODEL_LIGHT,
  CHAT_REASONING_EFFORT,
  resolveRotatedChatModel,
} from '@/lib/constants/ai-models';
import type { getEntitlements as GetEntitlements } from '@/lib/entitlements/registry';
import { startChatTurnLangfuseTrace } from '@/lib/observability/langfuse';
import type { EveIdentityId } from '@/lib/ovie/identity';
import { OvieProgramError } from '@/lib/ovie/program';

type EntitlementsForPlan = ReturnType<typeof GetEntitlements>;

/**
 * Regex patterns for messages that can be handled by the lightweight model.
 * These are simple, tool-invocation-oriented requests that don't need
 * frontier-model reasoning.
 *
 * Kept here (not imported from route.ts) so `executeChatTurn` is self-contained.
 */
const SIMPLE_INTENT_PATTERNS = [
  /^(?:change|update|set|edit|make)\s+(?:my\s+)?(?:display\s*name|name|bio)\s+(?:to|:)/i,
  /^(?:add|connect|link)\s+(?:my\s+)?(?:instagram|twitter|x|tiktok|youtube|spotify|soundcloud|bandcamp|facebook|link|url|website)/i,
  /^(?:upload|change|update|set)\s+(?:my\s+)?(?:photo|avatar|picture|profile\s*pic|pfp)/i,
  /^(?:format|clean\s*up|fix)\s+(?:my\s+)?lyrics/i,
  /^check\s+(?:my\s+)?canvas/i,
  /^mark\s+\S+(?:\s+\S+)*\s+as\s+(?:uploaded|done|set)/i,
] as const;

/**
 * Determines whether a request can be handled by the lightweight (Haiku) model.
 *
 * Returns true for free-tier users (limited tools, simple Q&A) and short
 * conversations with clearly simple intents (profile edits, link adds).
 */
export function canUseLightModel(
  messages: UIMessage[],
  aiCanUseTools: boolean,
  lastUserText?: string
): boolean {
  // Free-plan users don't have advanced tools — always use the light model
  if (!aiCanUseTools) return true;

  // Only consider light model for short conversations
  if (messages.length > 6) return false;

  const text = lastUserText ?? extractLastUserText(messages);
  if (!text) return false;

  // Short, clearly tool-oriented requests
  return text.length < 200 && SIMPLE_INTENT_PATTERNS.some(p => p.test(text));
}

export function isClientDisconnect(
  error: unknown,
  signal: AbortSignal | undefined
): boolean {
  const code = (error as NodeJS.ErrnoException)?.code;
  return (code === 'EPIPE' || code === 'ECONNRESET') && !!signal?.aborted;
}

/**
 * Collects the raw text of the most recent user turns (most-recent first),
 * preserving any `@kind:id[label]` entity tokens verbatim so the server can
 * resolve them. Used both for knowledge-context selection and entity hydration.
 */
export function recentUserTexts(uiMessages: UIMessage[], limit = 3): string[] {
  return [...uiMessages]
    .reverse()
    .filter(m => m.role === 'user')
    .slice(0, limit)
    .map(m =>
      (m.parts ?? [])
        .filter(
          (p): p is { type: 'text'; text: string } =>
            p.type === 'text' && typeof p.text === 'string'
        )
        .map(p => p.text)
        .join(' ')
    );
}

/**
 * Selects the music-industry knowledge context relevant to the recent
 * conversation. Uses the last 3 user turns so follow-up questions retain
 * context from earlier turns.
 */
export function selectKnowledgeContextForTurn(uiMessages: UIMessage[]): string {
  return selectKnowledgeContext(recentUserTexts(uiMessages).join(' '));
}

/**
 * User turns whose tool calls and results are replayed verbatim. Older turns
 * keep their text only, so large tool outputs are not re-sent on every turn.
 */
export const CHAT_TOOL_HISTORY_USER_TURNS = 2;

/**
 * Drops tool calls/results older than the last
 * `CHAT_TOOL_HISTORY_USER_TURNS` user turns (AI SDK `pruneMessages`).
 */
export function pruneStaleToolHistory(
  messages: ModelMessage[]
): ModelMessage[] {
  let userTurns = 0;
  for (let index = messages.length - 1; index > 0; index -= 1) {
    if (messages[index]?.role !== 'user') continue;
    userTurns += 1;
    if (userTurns === CHAT_TOOL_HISTORY_USER_TURNS) {
      return pruneMessages({
        messages,
        toolCalls: `before-last-${messages.length - index}-messages`,
      });
    }
  }
  return messages;
}

export { buildCachedSystemMessages } from '@/lib/chat/cached-system-messages';

export interface ExecuteChatTurnInput {
  /** Server-approved, post-confirmation text-only pilot. Never accept from request JSON. */
  writingPilot?: WritingPilotInput;
  uiMessages: UIMessage[];
  /**
   * Required for `mode='app'` (authenticated artist chat). Ignored when
   * `mode='onboarding'` — the anonymous visitor has no creator profile yet.
   */
  artistContext: ArtistContext | null;
  releases: ReleaseContext[];
  /** Catalog read health + total; omitted = loaded slice is the whole catalog. */
  releaseCatalog?: ReleaseCatalogMeta;
  /** Recording titles for the grounding guard; null/undefined = unknown (title rule skipped). */
  catalogTrackTitles?: readonly string[] | null;
  /** Internal creator-profile UUID. Null when anonymous (`mode='onboarding'`). */
  resolvedProfileId: string | null;
  resolvedConversationId: string | null;
  /** Clerk user id. Null when anonymous (`mode='onboarding'`). */
  userId: string | null;
  userPlan: string;
  planLimits: EntitlementsForPlan;
  insightsEnabled: boolean;
  accountContext?: ChatAccountContext;
  forceLightModel: boolean;
  /**
   * 👎 model-rotation step for this conversation (JOV-3362 / #11461).
   * 0/undefined = default model. Positive values select the matching entry
   * in `CHAT_MODEL_ROTATION_CHAIN` (clamped server-side) so a disliked
   * response is retried on a different model. Never overrides the
   * light-model path (cost lever / onboarding stay on Haiku).
   */
  modelRotationStep?: number;
  /** Precomputed once per turn to avoid repeated message scans. */
  lastUserText?: string;
  /**
   * Plan-locked tool stubs present in `tools` this turn (GH #13304).
   * Drives the system-prompt section that instructs the model to explain
   * what it would produce + relay one upgrade line instead of erroring.
   */
  lockedTools?: readonly {
    readonly name: string;
    readonly label: string;
    readonly planRequired: string;
  }[];
  /**
   * Opportunity card pinned when the thread was opened from the inbox
   * (JOV-3933). Injected into the system prompt as ground truth.
   */
  pinnedOpportunity?: PinnedOpportunityContext | null;
  /**
   * Pre-built tools for the turn. The caller composes free + paid tool sets
   * based on plan and feature flags before invoking. For `mode='onboarding'`,
   * the caller passes the ONBOARDING_TOOLS palette.
   */
  tools: ToolSet;
  /** Optional Eve core-chat port, primarily for deterministic harnesses. */
  coreChatHarness?: CoreChatHarness;
  signal: AbortSignal;
  requestId: string;
  /** Telemetry hooks (Sentry in prod, no-op in eval/tests). */
  telemetry?: ChatTelemetry;
  /** Optional durable persistence hook for model stream failures. */
  onStreamError?: (
    error: unknown,
    context: StreamErrorInfo
  ) => PromiseLike<void> | void;
  /** Optional knowledge retrieval seam for deterministic tests and evals. */
  knowledgeRetriever?: typeof retrieveKnowledgeContext;
  /**
   * Mode discriminator (JOV-2132). `'app'` is the existing authenticated
   * artist chat path; `'onboarding'` is the anonymous /start visitor flow
   * that uses the Stanley-style ONBOARDING_SYSTEM_PROMPT, skips knowledge
   * context, and never reads artistContext. Default `'app'` keeps existing
   * callers behaviour-stable.
   */
  mode?: 'app' | 'onboarding';
  /**
   * Bound Eve identity pack (JOV-5216 / JOV-5239). Ovie prepends pack
   * instructions so self-id follows the selected door. Jovie leaves the
   * existing artist system prompt unchanged.
   */
  identity?: {
    readonly id: EveIdentityId;
    readonly instructions: string;
  };
}

export interface ChatTurnFinishSignals {
  /** True when the model still wanted another tool round at the step cap. */
  readonly toolStepCapExhausted: boolean;
}

export interface ExecuteChatTurnResult {
  /** Invocation-local original writer record; absent for existing callers. */
  writingDraft?: Promise<WritingPilotResult<WritingPilotDraft>>;
  /** The streamText result. Caller wraps with `.toUIMessageStreamResponse()`. */
  streamResult: ReturnType<typeof streamText>;
  /** Resolved model id (`anthropic/...`). Useful for parity assertions and traces. */
  selectedModel: string;
  /** Composed system prompt. Useful for parity tests and eval reproduction. */
  systemPrompt: string;
  /** Names of tools registered for this turn (deterministic order). */
  toolNames: readonly string[];
  /** Eve trace promise. The existing stream remains authoritative and starts immediately. */
  coreChatTrace: Promise<CoreChatHarnessTrace>;
  /** Pre-converted model messages (the AI SDK input). */
  modelMessages: ModelMessage[];
  /** Terminal signals populated as the model stream finishes. */
  readonly turnSignals: ChatTurnFinishSignals;
}

/**
 * Pure execution of a single chat turn.
 *
 * Caller (route handler or eval script) is responsible for:
 *  - auth, billing, kill switches, rate limiting (route only)
 *  - intent-route short-circuit (route only — never enters here)
 *  - resolving artist context + releases
 *  - building the tool set (closure-captured profileId etc.)
 *  - shaping the response (`.toUIMessageStreamResponse()` in prod)
 *  - error handling around any synchronous throw
 *
 * `executeChatTurn` owns: knowledge context selection, system prompt
 * assembly, model messages conversion, model selection, telemetry tagging,
 * and the `streamText()` invocation.
 */
export async function executeChatTurn(
  input: ExecuteChatTurnInput
): Promise<ExecuteChatTurnResult> {
  const {
    uiMessages,
    artistContext,
    releases,
    catalogTrackTitles,
    resolvedConversationId,
    userId,
    userPlan,
    planLimits,
    insightsEnabled,
    accountContext,
    forceLightModel,
    modelRotationStep,
    lastUserText,
    lockedTools,
    pinnedOpportunity,
    tools,
    coreChatHarness = defaultCoreChatHarness,
    signal,
    requestId,
    resolvedProfileId,
    telemetry,
    onStreamError,
    knowledgeRetriever = retrieveKnowledgeContext,
    mode = 'app',
    identity,
  } = input;

  if (identity?.id === 'summer') {
    throw new OvieProgramError(
      'ovie-door-artist-jovie-fallthrough',
      'OV-mode cannot execute the artist Jovie turn. Summer owns the Ovie door response.'
    );
  }

  const writingPilot = input.writingPilot
    ? prepareWritingPilot(input.writingPilot, {
        requestId,
        conversationId: resolvedConversationId,
        mode,
      })
    : undefined;

  for (const message of uiMessages) {
    const partsError = validateChatMessageParts(message.parts);
    if (partsError) throw new Error(partsError);
  }
  const hasAttachmentContext = chatMessagesContainAttachments(uiMessages);

  const disclosureProbeText =
    lastUserText ?? extractLastUserText(uiMessages) ?? '';
  const blockedForDisclosure =
    disclosureProbeText.length > 0 &&
    isPromptDisclosureRequest(disclosureProbeText);

  // Onboarding mode swaps in the Stanley-style prompt and skips the
  // music-industry knowledge context. Authenticated `mode='app'` keeps the
  // existing buildSystemPrompt path so this refactor is behaviour-stable for
  // in-app chat.
  let systemPromptParts: SystemPromptParts;
  if (mode === 'onboarding') {
    systemPromptParts = { stable: ONBOARDING_SYSTEM_PROMPT, dynamic: '' };
  } else {
    // Runtime guard rather than a `as ArtistContext` cast — the type system
    // can't express "non-null when mode='app'" without a discriminated union,
    // and we'd rather fail fast at the entry than crash inside buildSystemPrompt.
    if (!artistContext) {
      throw new Error('artistContext is required when mode is "app"');
    }
    const userTexts = recentUserTexts(uiMessages);
    const knowledgeContext = blockedForDisclosure
      ? ''
      : await knowledgeRetriever(userTexts.join(' '), signal);
    // App-mode assembly (entity hydration incl. beyond-slice release tokens,
    // catalog meta threading) lives in turn-app-prompt.ts.
    systemPromptParts = await assembleAppModeSystemPrompt({
      artistContext,
      releases,
      releaseCatalog: input.releaseCatalog,
      profileId: resolvedProfileId,
      userTexts,
      aiCanUseTools: planLimits.booleans.aiCanUseTools,
      aiWeeklyMessageLimit: planLimits.limits.aiWeeklyMessageLimit,
      insightsEnabled,
      knowledgeContext,
      pinnedOpportunity,
      identity,
      lockedTools,
      accountContext,
    });
  }
  if (writingPilot) {
    systemPromptParts = { ...systemPromptParts, dynamic: writingPilot.prompt };
  }
  if (hasAttachmentContext && !writingPilot) {
    systemPromptParts = {
      ...systemPromptParts,
      dynamic: [systemPromptParts.dynamic, ATTACHMENT_TRUST_BOUNDARY_PROMPT]
        .filter(Boolean)
        .join('\n\n'),
    };
  }
  const systemPrompt = joinSystemPromptParts(systemPromptParts);

  // Approved context is sufficient for the pilot; never replay tools or approvals.
  const modelMessages: ModelMessage[] = writingPilot
    ? [{ role: 'user', content: 'Write the approved response.' }]
    : pruneStaleToolHistory(
        await convertToModelMessages(modelHistory(uiMessages))
      );

  // `forceLightModel` is the runtime lever (Statsig `ai_chat_force_light`)
  // that degrades the entire chat surface to the light model during a
  // provider incident, overriding the per-request heuristic. Intermediate
  // variable keeps the precedence explicit (|| binds tighter than ?:).
  const shouldUseLightModel =
    forceLightModel ||
    canUseLightModel(
      uiMessages,
      planLimits.booleans.aiCanUseTools,
      lastUserText
    );
  // 👎 rotation (JOV-3362 / #11461): a disliked response routes the next
  // turn to a different chain model. Light-model routing wins — it is the
  // incident cost lever and the free-plan/onboarding path.
  const selectedModel = shouldUseLightModel
    ? CHAT_MODEL_LIGHT
    : resolveRotatedChatModel(modelRotationStep);
  const gatewayRetryChain = buildGatewayRetryChain(selectedModel);
  let gatewayBudgetAlerted = false;
  const reportGatewayBudgetExceeded = (error: unknown) => {
    if (gatewayBudgetAlerted) return;
    gatewayBudgetAlerted = true;
    telemetry?.setTags?.({
      chat_gateway_budget_exceeded: 'true',
      errorType: 'gateway_budget_exceeded',
    });
    telemetry?.addBreadcrumb?.({
      category: 'ai-chat',
      message: 'gateway_budget_exceeded',
      level: 'error',
      data: {
        requestId,
        conversationId: resolvedConversationId,
        selectedModel,
        retryChain: gatewayRetryChain.join(','),
      },
    });
    const alertError = Object.assign(
      new Error('AI Gateway API key budget exceeded'),
      {
        name: 'GatewayBudgetExceededError',
        code: GATEWAY_BUDGET_EXCEEDED_ERROR_CODE,
        cause: error,
      }
    );
    void telemetry?.captureException?.(alertError, {
      tags: {
        feature: 'ai-chat',
        errorType: 'gateway_budget_exceeded',
        alert: 'ai_gateway_budget',
      },
      extra: {
        userId,
        requestId,
        profileId: resolvedProfileId,
        conversationId: resolvedConversationId,
        selectedModel,
        retryChain: gatewayRetryChain,
      },
    });
  };
  const rotatingModel = writingPilot
    ? gateway(selectedModel)
    : {
        ...createRotatingGatewayLanguageModel({
          models: gatewayRetryChain,
          resolveModel: modelId => gateway(modelId),
          onRotate: ({ from, to, error }) => {
            telemetry?.setTags?.({
              chat_model: to,
              chat_gateway_rotated: 'true',
            });
            telemetry?.addBreadcrumb?.({
              category: 'ai-chat',
              message: 'gateway_provider_retry',
              level: 'warning',
              data: { from, to, requestId },
            });
            if (isGatewayBudgetExceededError(error)) {
              reportGatewayBudgetExceeded(error);
            }
          },
        }),
        // The retry wrapper must preserve Gateway's URL pass-through capability.
        supportedUrls: gateway(selectedModel).supportedUrls,
      };

  const effectiveTools = hasAttachmentContext
    ? restrictToolsForAttachmentContext(tools)
    : tools;
  const directMerchRequest =
    mode === 'app' && !hasAttachmentContext && resolvedProfileId
      ? /^(?:please\s+|(?:can|could|would) you\s+)?(make|create|design|generate|preview)\s+(?:some\s+)?merch(?:\s+please)?[.!?]*$/i.exec(
          disclosureProbeText.trim()
        )
      : null;
  const merchTool = directMerchRequest
    ? directMerchRequest[1]?.toLowerCase() === 'preview'
      ? 'previewMerchOptions'
      : 'createMerch'
    : null;
  const toolNames = writingPilot
    ? []
    : Object.keys(effectiveTools).sort((a, b) => a.localeCompare(b));
  const toolStepLimit = resolveChatToolStepLimit(
    planLimits.booleans.aiCanUseTools
  );
  const turnSignals = { toolStepCapExhausted: false };

  const coreChatTrace = writingPilot
    ? Promise.resolve(
        makeCoreChatResult(
          { requestId },
          { status: 'disabled', reason: 'feature_disabled' }
        ).trace
      )
    : resolveCoreChatTrace({
        harness: coreChatHarness,
        input: {
          requestId,
          mode,
          selectedModel,
          toolNames,
          userMessage: blockedForDisclosure
            ? null
            : disclosureProbeText || null,
          signal,
        },
        blockedForDisclosure,
      });

  void coreChatTrace.then(trace => {
    if (trace.status === 'disabled' && trace.reason === 'feature_disabled') {
      return;
    }
    telemetry?.setTags?.({
      chat_eve_available: String(trace.available),
      chat_eve_status: trace.status,
      chat_eve_reason: trace.reason,
    });
  });

  // Tag the request scope with chat-specific dimensions so all telemetry
  // events for this turn (errors, perf, breadcrumbs) are filterable
  // together. `chat_conversation_id` goes in `extra` (high cardinality);
  // `chat_has_tools` reflects the real plan capability boundary rather
  // than a count of always-on freeTools.
  telemetry?.setTags?.({
    chat_model: selectedModel,
    chat_force_light: String(forceLightModel),
    chat_model_rotation_step: String(modelRotationStep ?? 0),
    chat_has_tools: String(planLimits.booleans.aiCanUseTools),
  });
  if (resolvedConversationId) {
    telemetry?.setExtra?.(
      'chat_conversation_id',
      resolvedConversationId.slice(0, 120)
    );
  }

  const promptRegistry = resolveChatPromptRegistryEntry(mode);
  const langfuseTrace = await startChatTurnLangfuseTrace({
    requestId,
    conversationId: resolvedConversationId,
    userId,
    userPlan,
    mode,
    selectedModel,
    toolNames,
    promptRegistry,
    messageCount: uiMessages.length,
    blockedForDisclosure,
  });

  let replyStarted = false;
  const rawStreamResult = streamText({
    model: blockedForDisclosure
      ? (createStaticTextLanguageModel(
          PROMPT_DISCLOSURE_REFUSAL
        ) as unknown as LanguageModel)
      : (rotatingModel as unknown as LanguageModel),
    system: buildCachedSystemMessages(systemPromptParts),
    // Text-only chat models get attachments as notes, never as file parts.
    messages: chatModelsAcceptFileInput(gatewayRetryChain)
      ? modelMessages
      : describeAttachmentsForTextOnlyModel(modelMessages),
    ...(writingPilot
      ? {
          ...writingPilotBounds(writingPilot.budget),
          maxRetries: 0,
          toolChoice: 'none' as const,
        }
      : {}),
    experimental_download: writingPilot ? undefined : downloadChatAttachments,
    tools: blockedForDisclosure || writingPilot ? undefined : effectiveTools,
    stopWhen:
      blockedForDisclosure || writingPilot
        ? undefined
        : stepCountIs(toolStepLimit),
    prepareStep:
      blockedForDisclosure || writingPilot
        ? undefined
        : ({ steps, stepNumber }) => {
            if (stepNumber === 0 && merchTool && effectiveTools[merchTool]) {
              return { toolChoice: { type: 'tool', toolName: merchTool } };
            }
            const restrictedTools = resolveImportBioRestrictedTools(
              steps,
              stepNumber
            );
            if (restrictedTools) {
              return { activeTools: restrictedTools };
            }
            return {};
          },
    abortSignal: signal,
    // First text, not hidden thinking, is what an artist waits on. The
    // provider default on glm-5.3 spent ~45s reasoning before any visible
    // word (prod walk 2026-11-02, 1,561 reasoning deltas).
    reasoning: CHAT_REASONING_EFFORT,
    providerOptions: {
      gateway: {
        ...(writingPilot ? { models: [] } : {}),
        tags: ['feature:jovie-chat', `surface:${mode}`],
      },
    },
    // JOV-4400 (Tim, 2026-11-24): do not artificially sleep between words.
    // Progressive deltas come from the model stream; UI coalescing stays on
    // useJovieChat experimental_throttle (50ms). Preserve copy-floor repair
    // so streamed and persisted text stay clean (canon/VOICE.md).
    experimental_transform: [copyFloorRepairTransform()],
    experimental_telemetry: buildAiTelemetry({
      functionId: 'jovie-chat',
      identity: {
        userId,
        sessionId: resolvedConversationId,
      },
      metadata: {
        model: selectedModel,
        plan: userPlan,
        chatToolStepLimit: toolStepLimit,
      },
    }),
    onChunk: ({ chunk }) => {
      replyStarted ||= isReplyChunk(chunk);
    },
    onFinish: async ({ steps, text, finishReason }) => {
      // ASS-95: blank artist-facing text soft-recovers at the persist gate
      // (EMPTY_ASSISTANT_REPLY_FALLBACK). Do not abort; log after tool-step-cap
      // tags so callers that invoke onFinish without awaiting still see
      // chat_tool_step_cap_exhausted (run.parity exact-head).
      const blankArtistText = !(typeof text === 'string' && text.trim());
      let promptLeakBlocked = false;
      if (!blockedForDisclosure && typeof text === 'string') {
        const sanitized = sanitizeAssistantResponse(text);
        if (sanitized.leaked) {
          promptLeakBlocked = true;
          telemetry?.setTags?.({
            chat_prompt_leak_blocked: 'true',
          });
          telemetry?.addBreadcrumb?.({
            category: 'ai-chat',
            message: 'chat_prompt_leak_blocked',
            level: 'warning',
            data: {
              requestId,
              conversationId: resolvedConversationId,
              profileId: resolvedProfileId,
              plan: userPlan,
              mode,
            },
          });
          await telemetry?.captureException?.(
            new Error('Assistant response matched system-prompt leak markers'),
            {
              tags: { feature: 'ai-chat', errorType: 'prompt_leak_blocked' },
              extra: {
                requestId,
                conversationId: resolvedConversationId,
                profileId: resolvedProfileId,
                leakedChars: text.length,
              },
            }
          );
        } else if (text.length > 0 && detectSystemPromptLeak(text)) {
          telemetry?.setTags?.({
            chat_prompt_leak_detected: 'true',
          });
        }
      }

      langfuseTrace.endSuccess({
        text: typeof text === 'string' ? text : undefined,
        stepCount: steps.length,
        leaked: promptLeakBlocked,
      });

      if (
        !blockedForDisclosure &&
        !writingPilot &&
        isChatToolStepCapExhausted(steps, toolStepLimit)
      ) {
        turnSignals.toolStepCapExhausted = true;

        telemetry?.setTags?.({
          chat_tool_step_cap_exhausted: 'true',
        });
        telemetry?.setExtra?.('chat_tool_step_count', steps.length);
        telemetry?.setExtra?.('chat_tool_step_limit', toolStepLimit);
        telemetry?.addBreadcrumb?.({
          category: 'ai-chat',
          message: 'chat_tool_step_cap_exhausted',
          level: 'warning',
          data: {
            stepLimit: toolStepLimit,
            stepCount: steps.length,
            requestId,
            conversationId: resolvedConversationId,
            profileId: resolvedProfileId,
            plan: userPlan,
            mode,
          },
        });
      }

      if (blankArtistText) {
        const hadTools = steps.some(step => step.toolCalls.length > 0);
        console.error('[chat] model turn produced blank artist-facing text', {
          requestId,
          mode,
          selectedModel,
          finishReason,
          steps: steps.length,
          hadTools,
          aborted: signal?.aborted ?? false,
        });
        await telemetry?.captureException?.(
          Object.assign(
            new Error('Model turn produced blank artist-facing text'),
            { name: 'EmptyChatTurnError' }
          ),
          {
            tags: { feature: 'ai-chat', errorType: 'empty_output' },
            extra: {
              userId,
              messageCount: uiMessages.length,
              requestId,
              profileId: resolvedProfileId,
              conversationId: resolvedConversationId,
              hadTools,
            },
          }
        );
      }
    },
    onAbort: ({ steps }) => {
      console.error('[chat] model stream aborted', {
        requestId,
        mode,
        selectedModel,
        steps: steps.length,
        reason:
          signal?.reason instanceof Error
            ? `${signal.reason.name}: ${signal.reason.message}`
            : String(signal?.reason ?? 'unknown'),
      });
    },
    onError: async ({ error }) => {
      if (isClientDisconnect(error, signal)) return;

      // Always leave the real provider error in runtime logs: callers map it to
      // recovery copy and telemetry is optional, so it was otherwise invisible
      // (JOV-6533: 200 + "Message paused" with no trace anywhere).
      // console.error, not logger: the app logger is a no-op in production builds,
      // and this line exists to be visible in Vercel runtime logs.
      console.error('[chat] model stream error', {
        message: error instanceof Error ? error.message : String(error),
        name: error instanceof Error ? error.name : undefined,
        cause:
          error instanceof Error && error.cause instanceof Error
            ? error.cause.message
            : undefined,
        requestId,
        mode,
        selectedModel,
      });
      langfuseTrace.endError(error);

      if (isGatewayBudgetExceededError(error)) {
        reportGatewayBudgetExceeded(error);
      } else {
        telemetry?.captureException?.(error, {
          tags: { feature: 'ai-chat', errorType: 'streaming' },
          extra: {
            userId,
            messageCount: uiMessages.length,
            requestId,
            profileId: resolvedProfileId,
            conversationId: resolvedConversationId,
          },
        });
      }
      await onStreamError?.(error, { replyStarted });
    },
  });

  const leakGuarded = blockedForDisclosure
    ? rawStreamResult
    : wrapStreamResultWithLeakGuard(rawStreamResult);
  // Post-generation grounding check: claims about the artist's own data must
  // match the facts the server loaded this turn (JOV grounding guard).
  const streamResult =
    blockedForDisclosure || mode !== 'app' || !artistContext
      ? leakGuarded
      : wrapStreamResultWithGroundingGuard(
          leakGuarded,
          buildGroundingFacts(artistContext, releases, catalogTrackTitles),
          violation => {
            telemetry?.setTags?.({
              chat_grounding_violation: violation.kind,
            });
            telemetry?.addBreadcrumb?.({
              category: 'ai-chat',
              message: 'chat_grounding_violation',
              level: 'warning',
              data: { requestId, kind: violation.kind, mode },
            });
          }
        );

  return {
    ...(writingPilot
      ? {
          writingDraft: blockedForDisclosure
            ? Promise.resolve({
                ok: false as const,
                code: 'draft_unavailable' as const,
              })
            : recordWritingPilotDraft({
                prepared: writingPilot,
                signal,
                selectedModel,
                systemPrompt,
                text: streamResult.text,
                response: streamResult.response,
                providerMetadata: streamResult.providerMetadata,
              }),
        }
      : {}),
    streamResult,
    selectedModel,
    systemPrompt,
    toolNames,
    coreChatTrace,
    modelMessages,
    turnSignals,
  };
}

async function resolveCoreChatTrace(input: {
  harness: CoreChatHarness;
  input: Parameters<CoreChatHarness['runCoreChatTurn']>[0];
  blockedForDisclosure: boolean;
}): Promise<CoreChatHarnessTrace> {
  if (input.blockedForDisclosure) {
    return makeCoreChatResult(input.input, {
      status: 'disabled',
      reason: 'prompt_disclosure_blocked',
    }).trace;
  }

  try {
    const result = await input.harness.runCoreChatTurn(input.input);
    if (
      !isCoreChatHarnessTrace(result?.trace) ||
      result.trace.requestId !== input.input.requestId
    ) {
      return makeCoreChatResult(input.input, {
        status: 'fallback',
        reason: 'harness_error',
      }).trace;
    }
    return result.trace;
  } catch {
    return makeCoreChatResult(input.input, {
      status: 'fallback',
      reason: 'harness_error',
    }).trace;
  }
}

function wrapStreamResultWithLeakGuard<T extends ReturnType<typeof streamText>>(
  streamResult: T
): T {
  const textPromise = streamResult?.text;
  if (!textPromise) {
    return streamResult;
  }

  const sanitizedTextPromise = Promise.resolve(textPromise).then(
    text => sanitizeAssistantResponse(text).text
  );
  void sanitizedTextPromise.catch(() => undefined);

  return Object.create(streamResult, {
    text: {
      value: sanitizedTextPromise,
    },
  }) as T;
}
