/**
 * Auth-step free-text that mirrors visible AuthShell CTAs (ONB-74).
 *
 * After Keep reaches Reserve/Claim auth, visitors type the email or
 * “continue with google|apple” into chat instead of using the form.
 * Without a client intercept those phrases hit the LLM and refuse; this
 * parser only admits whole-message CTA mirrors so unrelated chat stays put.
 */

import { isAuthEmailAddress } from '@/lib/auth/auth-shell-intent';
import type { PrimaryAuthOAuthProvider } from '@/lib/auth/oauth-providers';

export type AuthStepCtaIntent =
  | { readonly kind: 'email'; readonly email: string }
  | { readonly kind: 'oauth'; readonly provider: PrimaryAuthOAuthProvider };

/**
 * Verb + with + google|apple. Bare “google” alone is rejected so chat about
 * Google services does not false-fire OAuth (Keep/Revise gate).
 */
const AUTH_OAUTH_CTA_PATTERN =
  /^(?:(?:i\s+(?:want\s+to|wanna)\s+)?(?:continue|sign(?:\s+me)?\s*[-]?\s*up|log\s*in|login|sign\s*in)(?:\s+with)\s+|with\s+)(google|apple)(?:\s+please)?$/i;

export function parseAuthStepCtaIntent(text: string): AuthStepCtaIntent | null {
  const trimmed = text.replaceAll(/\s+/g, ' ').trim();
  if (!trimmed) return null;

  if (isAuthEmailAddress(trimmed)) {
    return { kind: 'email', email: trimmed };
  }

  const core = trimmed.replace(/[.!]+$/g, '').trim();
  if (!core) return null;

  const match = AUTH_OAUTH_CTA_PATTERN.exec(core);
  if (!match?.[1]) return null;
  const provider = match[1].toLowerCase();
  if (provider !== 'google' && provider !== 'apple') return null;
  return { kind: 'oauth', provider };
}

/** True when the onboarding AuthShell card is mounted (Reserve/Claim). */
export function isOnboardingAuthStepVisible(
  root: ParentNode | null | undefined = typeof document === 'undefined'
    ? null
    : document
): boolean {
  if (!root) return false;
  return Boolean(root.querySelector('[data-onboarding-auth-anchor]'));
}
