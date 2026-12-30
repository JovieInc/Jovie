/**
 * AI Gateway model identifiers.
 *
 * Format: `provider/model-name` (forward slash).
 * The Vercel AI Gateway requires this format — using a colon (`:`) instead
 * of a slash will result in a 404 GatewayModelNotFoundError.
 *
 * @see https://ai-sdk.dev/providers/ai-sdk-providers/ai-gateway
 */

/**
 * Founder gateway policy (Tim STRICT 2026-09-17, locked 2026-09-17 per
 * JOV-8109): the Jovie AI Gateway allowlist is exactly zai/glm-5.3,
 * zai/glm-5.3-flash, and typesafe-ai/jev. Anything else is rejected
 * `forbidden`, which surfaced as empty chat turns (JOV-6533). Keep every
 * runtime text model on the allowlist — `gateway()` enforces this list
 * fail-closed. Expensive work goes through subscriptions, never the Gateway.
 */
export const GATEWAY_ALLOWED_MODELS: readonly string[] = [
  'typesafe-ai/jev',
  'zai/glm-5.3',
  'zai/glm-5.3-flash',
];

export const CINEMATIC_STILL_IMAGE_MODEL = 'bfl/flux-3.1-image';

/**
 * Kit shot image model (JOV-17676): reference-image editing with up to 10
 * inputs, $0.01 per image, and a zero-data-retention provider. The team's
 * Gateway ZDR policy refuses FLUX 3.1, Recraft and spacexai Grok Imagine.
 */
export const KIT_SHOT_IMAGE_MODEL = 'meta/muse-image-2.0';

/**
 * Gateway image-model allowlist (JOV-8109): `gateway.image()` is also
 * fail-closed. Only approved image models may pass; anything else throws before it can bill the gateway.
 */
export const GATEWAY_ALLOWED_IMAGE_MODELS: readonly string[] = [
  CINEMATIC_STILL_IMAGE_MODEL,
  'recraft/recraft-v3',
  'spacexai/grok-imagine-image',
  KIT_SHOT_IMAGE_MODEL,
];

/**
 * Whether the live Gateway draws merch and photo edits for artists. Merch
 * needs a model with a transparent background, and photo edits need private
 * storage first (JOV-16549). Until then no plan offers them.
 */
export const ARTIST_IMAGE_GENERATION_OPEN: boolean = false;

/**
 * Whether Jovie draws cover art. Separate from the switch above because the
 * one image model the founder allowed on 2026-12-27 can draw covers but not
 * merch. Flip it in the change that ships a cover the founder has seen.
 */
export const ALBUM_ART_GENERATION_OPEN: boolean = false;

/**
 * Providers banned on the Vercel AI Gateway (Tim directive 2026-09-28,
 * JOV-7119): per-token API billing for OpenAI or Anthropic is not allowed under
 * any path. GPT-6-class usage is permitted only on founder-owned subscriptions
 * (e.g. the Codex lane), never through the gateway. Callers must fail fast —
 * never silently fall back to another model on these providers.
 */
export const GATEWAY_BANNED_PROVIDERS: readonly string[] = [
  'openai',
  'anthropic',
];

export function isGatewayBannedModel(modelId: string): boolean {
  const provider = modelId.split('/', 1)[0];
  return GATEWAY_BANNED_PROVIDERS.includes(provider);
}

/**
 * Throws when a gateway text model id is not on the fail-closed allowlist
 * (JOV-8109). Banned providers (JOV-7119) get their own clearer error.
 */
export function assertGatewayModelAllowed(modelId: string): void {
  if (isGatewayBannedModel(modelId)) {
    throw new Error(
      `AI Gateway model "${modelId}" uses a banned provider (${GATEWAY_BANNED_PROVIDERS.join('/')}) — OpenAI and Anthropic are not billed through the gateway (JOV-7119).`
    );
  }
  if (!GATEWAY_ALLOWED_MODELS.includes(modelId)) {
    throw new Error(
      `AI Gateway model "${modelId}" is not on the allowlist (${GATEWAY_ALLOWED_MODELS.join(', ')}) — the gateway is fail-closed and everything else is denied (${GATEWAY_ALLOWLIST_NAME}, JOV-8109).`
    );
  }
}

/**
 * Throws when a gateway image model id is not on the image allowlist
 * (JOV-8109). Same fail-closed policy as {@link assertGatewayModelAllowed}.
 */
export function assertGatewayImageModelAllowed(modelId: string): void {
  if (isGatewayBannedModel(modelId)) {
    throw new Error(
      `AI Gateway image model "${modelId}" uses a banned provider (${GATEWAY_BANNED_PROVIDERS.join('/')}) — OpenAI and Anthropic are not billed through the gateway (JOV-7119).`
    );
  }
  if (!GATEWAY_ALLOWED_IMAGE_MODELS.includes(modelId)) {
    throw new Error(
      `AI Gateway image model "${modelId}" is not on the image allowlist (${GATEWAY_ALLOWED_IMAGE_MODELS.join(', ')}) — the gateway is fail-closed (JOV-8109).`
    );
  }
}

/** Stable operator-facing name for the founder-owned Gateway model policy. */
export const GATEWAY_ALLOWLIST_NAME = 'founder-strict-2026-09-17';

/** Primary chat model used for the Jovie AI assistant (complex tasks) */
export const CHAT_MODEL = 'zai/glm-5.3';

/** Lightweight chat model for simple tool-calling tasks (profile edits, link adds) */
export const CHAT_MODEL_LIGHT = 'zai/glm-5.3-flash';

/** Output formats the kit engine generates (JOV-17676). */
export const KIT_SHOT_FORMATS = ['retargeting-hero'] as const;

export type KitShotFormat = (typeof KIT_SHOT_FORMATS)[number];

export interface KitShotModelPin {
  /** Gateway image model; must be on {@link GATEWAY_ALLOWED_IMAGE_MODELS}. */
  readonly imageModelId: string;
  readonly size: `${number}x${number}`;
  /** Gateway list price for one image at `size`, used for the budget hard stop. */
  readonly estimatedUsdPerImage: number;
  /** Vision model for the kit check; must accept image input on the Gateway. */
  readonly checkModelId: string;
  readonly estimatedUsdPerCheck: number;
}

/**
 * One pinned model per kit shot format. GPT Image is banned (JOV-7119) and
 * FLUX 3.1 has no ZDR provider, so the pin is Muse Image 2.0. Nano Banana 2
 * (Google Flash Image, ZDR, about $0.10 at 2K) is the A/B alternate. The
 * check runs on the light chat model, the one allowlisted model with vision. A change here ships only with a kit-shot eval that beats the pin.
 */
export const KIT_SHOT_MODEL_PINS: Readonly<
  Record<KitShotFormat, KitShotModelPin>
> = {
  'retargeting-hero': {
    imageModelId: KIT_SHOT_IMAGE_MODEL,
    size: '2000x2000',
    estimatedUsdPerImage: 0.01,
    checkModelId: CHAT_MODEL_LIGHT,
    estimatedUsdPerCheck: 0.015,
  },
};

/**
 * Chat models that accept file input (images, video, PDF) natively. Every
 * allowlisted chat model is text-only today (gateway metadata: input
 * modalities `text`), so chat attachments reach the model as text notes
 * (`describeAttachmentsForTextOnlyModel`). Add a model here only once the
 * gateway lists a non-text input modality for it.
 */
export const CHAT_MODELS_WITH_FILE_INPUT: readonly string[] = [];

/**
 * Reasoning effort for the user-facing chat stream (latency sensitive). The
 * chat evals pass the same value so they score what artists actually get.
 */
export const CHAT_REASONING_EFFORT = 'low' as const;

/**
 * Fallback chain for the 👎 model-rotation recovery loop (JOV-3362 / #11461).
 *
 * Index 0 is the default chat model. When a user thumbs-down a response, the
 * conversation's next turn is routed to the next entry. Only gateway-allowlisted
 * models (GATEWAY_ALLOWED_MODELS) may appear here.
 */
export const CHAT_MODEL_ROTATION_CHAIN: readonly string[] = [
  CHAT_MODEL,
  CHAT_MODEL_LIGHT,
];

/**
 * Resolve a rotation step (client-supplied integer) to a chain model.
 * Clamps out-of-range values so a hostile or stale client can only ever
 * select a model from the vetted chain.
 */
export function resolveRotatedChatModel(step: number | undefined): string {
  const chain = CHAT_MODEL_ROTATION_CHAIN;
  if (
    typeof step !== 'number' ||
    !Number.isInteger(step) ||
    step <= 0 ||
    chain.length === 0
  ) {
    return CHAT_MODEL;
  }
  return chain[Math.min(step, chain.length - 1)] ?? CHAT_MODEL;
}

/** Model used for AI-generated analytics insights */
export const INSIGHT_MODEL = 'zai/glm-5.3-flash';

/** Model used for AI-generated playlist pitches */
export const PITCH_MODEL = 'zai/glm-5.3-flash';

/** Lightweight model used for generating conversation titles */
export const TITLE_MODEL = 'zai/glm-5.3-flash';

/** Model used for YouTube packaging intelligence extraction */
export const PACKAGING_INTELLIGENCE_MODEL = 'zai/glm-5.3-flash';

/** Model used for the golden-journey design-taste sweep */
export const DESIGN_TASTE_SWEEP_MODEL = 'zai/glm-5.3';

/**
 * Album-art background model for AI SDK `generateImage` via the Gateway.
 *
 * The one image model the founder allowed for artists (2026-12-27): about one
 * cent an image, from a provider that keeps no data. A generation requests
 * three images. Another model needs a new founder yes, so there is no
 * environment override.
 */
export const ALBUM_ART_GATEWAY_IMAGE_MODEL = 'meta/muse-image-2.0';
