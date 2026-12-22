// api-budget: elevenlabs-tts 120/hr - chat voice promo and clone tools (priced ElevenLabs TTS/IVC reservations)
import 'server-only';

import {
  type ApiResponse,
  BudgetExhaustedError,
  callableSpec,
  hashCredential,
} from '@jovie/api-client';
import { createWebApiClient } from '@/lib/api-client/server';
import { env } from '@/lib/env-server';
import { serverFetch } from '@/lib/http/server-fetch';
import { CircuitBreaker } from '@/lib/spotify/circuit-breaker';

const DEFAULT_TIMEOUT_MS = 30_000;

function elevenLabsOrigin(): string {
  const host = callableSpec('elevenlabs').hosts[0];
  if (!host) {
    throw new Error('elevenlabs provider host missing from providers.json');
  }
  return `https://${host}`;
}

export const elevenLabsCircuitBreaker = new CircuitBreaker({
  name: 'elevenlabs',
  failureThreshold: 5,
  resetTimeout: 60_000,
  successThreshold: 2,
  failureWindow: 120_000,
  minimumRequestCount: 5,
  shouldCount: (error: unknown) => {
    if (error instanceof BudgetExhaustedError) return false;
    if (error instanceof Error && 'status' in error) {
      const status = (error as Error & { status?: number }).status;
      if (status === 429) return false;
    }
    return true;
  },
});

function parseDailyCapUsd(): number {
  const fromEnv = Number.parseFloat(env.ELEVENLABS_DAILY_HARD_CAP_USD ?? '');
  if (Number.isFinite(fromEnv) && fromEnv > 0) return fromEnv;
  return callableSpec('elevenlabs').pricing?.dailyCapUsd ?? 10;
}

function perCallUsd(): number {
  return callableSpec('elevenlabs').pricing?.perCallUsd ?? 0.05;
}

let cachedClient: ReturnType<typeof createWebApiClient> | null = null;

function getElevenLabsApiClient() {
  if (!cachedClient) {
    const apiKey = env.ELEVENLABS_API_KEY?.trim() ?? '';
    cachedClient = createWebApiClient({
      provider: 'elevenlabs',
      credential: hashCredential('elevenlabs', apiKey || 'unconfigured'),
      dailySpendCapUsd: parseDailyCapUsd(),
      authorize: async headers => {
        const key = env.ELEVENLABS_API_KEY?.trim();
        if (key) headers.set('xi-api-key', key);
      },
      fetch: elevenLabsApiFetch,
    });
  }
  return cachedClient;
}

const ELEVENLABS_BUDGET_PROBE_PATH = '/__jovie/budget-probe';

/** Wraps binary TTS bodies so api-client's text() path stays JSON. */
async function elevenLabsApiFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const url = String(input);
  if (url.includes(ELEVENLABS_BUDGET_PROBE_PATH)) {
    return new Response('{"ok":true}', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }

  return elevenLabsCircuitBreaker.execute(async () => {
    const response = await serverFetch(input, {
      ...init,
      timeoutMs: DEFAULT_TIMEOUT_MS,
      context: 'elevenlabs',
    });

    if (!response.ok) {
      return response;
    }

    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('audio')) {
      const arrayBuf = await response.arrayBuffer();
      const payload = JSON.stringify({
        encoding: 'base64',
        mimeType: contentType || 'audio/mpeg',
        data: Buffer.from(arrayBuf).toString('base64'),
      });
      return new Response(payload, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    return response;
  });
}

export class ElevenLabsBudgetExceededError extends Error {
  readonly code = 'ELEVENLABS_BUDGET_EXCEEDED';
  readonly retryAfterSeconds: number | null;

  constructor(message: string, retryAfterSeconds: number | null = null) {
    super(message);
    this.name = 'ElevenLabsBudgetExceededError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function isElevenLabsBudgetExceededError(
  error: unknown
): error is ElevenLabsBudgetExceededError {
  return (
    error instanceof ElevenLabsBudgetExceededError ||
    error instanceof BudgetExhaustedError
  );
}

function mapBudgetError(error: unknown): never {
  if (error instanceof BudgetExhaustedError) {
    const retryAt = error.retryAt;
    const retryAfterSeconds =
      retryAt != null
        ? Math.max(1, Math.ceil((retryAt - Date.now()) / 1000))
        : null;
    throw new ElevenLabsBudgetExceededError(error.message, retryAfterSeconds);
  }
  throw error;
}

export interface ElevenLabsAudioResult {
  readonly audioBase64: string;
  readonly mimeType: string;
}

export async function elevenLabsPaidRequest(options: {
  readonly path: string;
  readonly method: 'POST' | 'GET';
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly priceUsd?: number;
}): Promise<ApiResponse> {
  try {
    return await getElevenLabsApiClient().request({
      url: `${elevenLabsOrigin()}${options.path}`,
      method: options.method,
      headers: options.headers,
      body: options.body,
      priceUsd: options.priceUsd ?? perCallUsd(),
      priority: 'default',
      timeoutMs: DEFAULT_TIMEOUT_MS,
      maxAttempts: 2,
    });
  } catch (error) {
    mapBudgetError(error);
  }
}

export async function elevenLabsTextToSpeech(options: {
  readonly voiceId: string;
  readonly body: string;
}): Promise<ElevenLabsAudioResult> {
  const response = await elevenLabsPaidRequest({
    path: `/v1/text-to-speech/${encodeURIComponent(options.voiceId)}`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'audio/mpeg',
    },
    body: options.body,
  });

  if (response.status >= 400) {
    throw Object.assign(new Error(response.text.slice(0, 500)), {
      status: response.status,
    });
  }
  const parsed = response.json<{
    encoding?: string;
    data?: string;
    mimeType?: string;
  }>();
  if (parsed.encoding !== 'base64' || !parsed.data) {
    throw new Error('Unexpected ElevenLabs TTS response shape');
  }
  return {
    audioBase64: parsed.data,
    mimeType: parsed.mimeType ?? 'audio/mpeg',
  };
}

/** Reserve priced budget before non-HTTP clone flows that still bill when wired. */
export async function reserveElevenLabsToolBudget(): Promise<void> {
  try {
    await getElevenLabsApiClient().request({
      url: `${elevenLabsOrigin()}${ELEVENLABS_BUDGET_PROBE_PATH}`,
      method: 'GET',
      priceUsd: perCallUsd(),
      priority: 'default',
      maxAttempts: 1,
    });
  } catch (error) {
    mapBudgetError(error);
  }
}
