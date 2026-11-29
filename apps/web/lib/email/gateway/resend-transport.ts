/**
 * The one place in the app that talks to Resend. Only the send gateway calls
 * it; scripts/lib/external-api-guard.mjs fails CI on a Resend import or an
 * api.resend.com call anywhere else.
 */
import { Resend } from 'resend';
import { env } from '@/lib/env-server';
import type { PreparedEmail } from './policy';

export type TransportResult =
  | { readonly ok: true; readonly messageId: string | null }
  | { readonly ok: false; readonly error: string };

export interface EmailTransport {
  readonly name: 'resend';
  configured(): boolean;
  send(email: PreparedEmail): Promise<TransportResult>;
}

/**
 * A Resend call that hangs must not hold a sign-in until the function itself
 * times out. Past this budget the send reports a failure, so the caller shows
 * its retry copy and Sentry gets the error (degrade, not die).
 */
export const RESEND_SEND_TIMEOUT_MS = 8_000;

let client: Resend | null = null;

function getClient(): Resend {
  client ??= new Resend(env.RESEND_API_KEY ?? '');
  return client;
}

export const resendTransport: EmailTransport = {
  name: 'resend',
  configured: () => Boolean(env.RESEND_API_KEY),
  async send(email) {
    const request = {
      from: email.from,
      to: [email.to],
      ...(email.cc.length > 0 && { cc: [...email.cc] }),
      subject: email.subject,
      text: email.text,
      ...(email.html !== undefined && { html: email.html }),
      ...(email.replyTo && { replyTo: email.replyTo }),
      headers: { ...email.headers },
      tags: email.tags.map(tag => ({ ...tag })),
      ...(email.attachments.length > 0 && {
        attachments: email.attachments.map(attachment => ({
          filename: attachment.filename,
          content: attachment.content,
          contentType: attachment.contentType,
        })),
      }),
    };
    const signal = AbortSignal.timeout(RESEND_SEND_TIMEOUT_MS);
    const timedOut = (): TransportResult => ({
      ok: false,
      error: `Resend send timed out after ${RESEND_SEND_TIMEOUT_MS}ms`,
    });
    try {
      const response = await getClient().emails.send(request, {
        signal,
        ...(email.idempotencyKey && { idempotencyKey: email.idempotencyKey }),
      });
      if (response.error) {
        // The SDK turns an aborted fetch into a generic "Unable to fetch" error.
        return signal.aborted
          ? timedOut()
          : { ok: false, error: response.error.message };
      }
      return { ok: true, messageId: response.data?.id ?? null };
    } catch (error) {
      if (signal.aborted) return timedOut();
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Unknown Resend error',
      };
    }
  },
};
