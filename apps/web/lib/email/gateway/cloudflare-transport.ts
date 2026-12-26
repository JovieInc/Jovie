// api-budget: cloudflare-api 200/hr - one send per outgoing email, never retried; 0 until its settings exist
/**
 * Cloudflare Email Service transport. Like the Resend transport, only the send
 * gateway calls it. It stays off until both settings exist, and it never
 * retries: the API takes no idempotency key, so a repeat is a second email.
 */
import {
  callableSpec,
  createApiClient,
  hashCredential,
  MemoryLedgerStore,
} from '@jovie/api-client';
import { serverFetch } from '@/lib/http/server-fetch';
import type { PreparedEmail } from './policy';
import type { EmailTransport, TransportResult } from './resend-transport';

export const CLOUDFLARE_SEND_TIMEOUT_MS = 8_000;

const ERROR_PREFIX = 'email.sending.error.';

/**
 * Refusals about this message or this person. Another provider must not be
 * asked to deliver what Cloudflare turned down for the recipient.
 */
const FINAL_REFUSALS = new Set([
  'email.recipient_suppressed',
  'email.invalid',
  'email.too_big',
]);

/** The connection never opened, so no provider holds the message. */
const NEVER_CONNECTED = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'UND_ERR_CONNECT_TIMEOUT',
]);

interface SendEnvelope {
  success?: boolean;
  errors?: { message?: string }[];
  result?: {
    message_id?: string;
    permanent_bounces?: string[];
    suppressed_recipients?: string[];
  } | null;
}

function credentials(): { token: string; accountId: string } | null {
  const token = process.env.CLOUDFLARE_EMAIL_API_TOKEN?.trim();
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  return token && accountId ? { token, accountId } : null;
}

function address(value: string): string | { address: string; name: string } {
  const named = /^(.*?)\s*<([^<>]+)>$/.exec(value);
  return named?.[1] ? { name: named[1], address: named[2] } : value;
}

function requestBody(email: PreparedEmail) {
  return {
    from: address(email.from),
    to: [email.to],
    ...(email.cc.length > 0 && { cc: [...email.cc] }),
    subject: email.subject,
    text: email.text,
    ...(email.html !== undefined && { html: email.html }),
    ...(email.replyTo && { reply_to: address(email.replyTo) }),
    headers: { ...email.headers },
    ...(email.attachments.length > 0 && {
      attachments: email.attachments.map(attachment => ({
        disposition: 'attachment' as const,
        filename: attachment.filename,
        type: attachment.contentType ?? 'application/octet-stream',
        content: attachment.content,
      })),
    }),
  };
}

function connectionCode(error: unknown): string | undefined {
  const cause = error instanceof Error ? error.cause : undefined;
  const code = (cause as { code?: unknown } | undefined)?.code;
  return typeof code === 'string' ? code : undefined;
}

function parseEnvelope(text: string): SendEnvelope | null {
  try {
    return JSON.parse(text) as SendEnvelope;
  } catch {
    return null;
  }
}

// In memory on purpose: a sign-in code must not wait for a shared store.
const ledger = new MemoryLedgerStore();

interface Exchange {
  started: boolean;
  status: number | null;
  text: string;
  error: unknown;
}

/**
 * One attempt through the shared client, which stops calling a failing API.
 * What happened on the wire is recorded here, because the client's own error
 * hides whether Cloudflare could have accepted the message.
 */
async function post(
  auth: { token: string; accountId: string },
  body: object
): Promise<Exchange> {
  const seen: Exchange = {
    started: false,
    status: null,
    text: '',
    error: null,
  };
  const client = createApiClient({
    provider: 'cloudflare',
    credential: hashCredential('cloudflare', auth.token),
    store: ledger,
    authorize: headers => headers.set('Authorization', `Bearer ${auth.token}`),
    fetch: async (input, init) => {
      seen.started = true;
      try {
        const response = await serverFetch(String(input), {
          ...init,
          timeoutMs: CLOUDFLARE_SEND_TIMEOUT_MS,
          context: 'Cloudflare email send',
        });
        seen.status = response.status;
        seen.text = await response.text();
        return new Response(seen.text, {
          status: response.status,
          headers: response.headers,
        });
      } catch (error) {
        seen.error = error;
        throw error;
      }
    },
  });
  try {
    await client.request({
      url: `https://${callableSpec('cloudflare').hosts[0]}/client/v4/accounts/${auth.accountId}/email/sending/send`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      maxAttempts: 1,
      maxWaitMs: 0,
      timeoutMs: CLOUDFLARE_SEND_TIMEOUT_MS,
    });
  } catch (error) {
    seen.error ??= error;
  }
  return seen;
}

function failure(status: number, envelope: SendEnvelope | null) {
  const raw = envelope?.errors?.[0]?.message;
  const code = raw?.startsWith(ERROR_PREFIX)
    ? raw.slice(ERROR_PREFIX.length)
    : undefined;
  const error = `Cloudflare send failed (${status}${code ? `, ${code}` : ''})`;
  if (code && FINAL_REFUSALS.has(code)) {
    return { ok: false, error, delivery: 'refused' } as const;
  }
  // Cloudflare documents that none of its own error answers sent the message.
  // A 5xx without that answer came from somewhere else, so it proves nothing.
  return {
    ok: false,
    error,
    delivery: code || status < 500 ? 'not-sent' : 'unknown',
  } as const;
}

function accepted(
  email: PreparedEmail,
  envelope: SendEnvelope | null
): TransportResult {
  const lists = (list: string[] | undefined) =>
    list?.some(entry => entry.toLowerCase() === email.to.toLowerCase());
  const result = envelope?.result;
  if (lists(result?.suppressed_recipients)) {
    return {
      ok: false,
      error: 'Cloudflare dropped a suppressed recipient',
      delivery: 'refused',
    };
  }
  if (lists(result?.permanent_bounces)) {
    return {
      ok: false,
      error: 'Cloudflare reported a permanent bounce',
      delivery: 'refused',
    };
  }
  return { ok: true, messageId: result?.message_id ?? null };
}

export const cloudflareTransport: EmailTransport = {
  name: 'cloudflare',
  configured: () => Boolean(credentials()),
  async send(email) {
    const auth = credentials();
    if (!auth) {
      return {
        ok: false,
        error: 'Cloudflare email is not configured',
        delivery: 'not-sent',
      };
    }
    const seen = await post(auth, requestBody(email));
    if (seen.status !== null) {
      const envelope = parseEnvelope(seen.text);
      return seen.status >= 200 && seen.status < 300
        ? accepted(email, envelope)
        : failure(seen.status, envelope);
    }
    const code = connectionCode(seen.error);
    return {
      ok: false,
      error:
        seen.error instanceof Error
          ? seen.error.message
          : 'Unknown Cloudflare error',
      delivery:
        !seen.started || (code && NEVER_CONNECTED.has(code))
          ? 'not-sent'
          : 'unknown',
    };
  },
};
