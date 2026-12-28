'use client';

import {
  findPageAccountRefusal,
  PAGE_ACCOUNT_HEADER,
  PAGE_ARTIST_HEADER,
  type PageAccountRefusal,
} from './page-account-contract';

/**
 * Only an artist change carries typed text: the server has confirmed the same
 * account. Any other change could hand it to a different person.
 */
export type PageAccountChange =
  | {
      readonly reason: 'artist-changed';
      readonly refused: boolean;
      readonly unsavedText: string | null;
    }
  | {
      readonly reason: Exclude<PageAccountRefusal, 'artist-changed'>;
      readonly refused: boolean;
    };

interface PageAccount {
  readonly accountId: string;
  readonly sessionUserId: string | null;
}

let pageAccount: PageAccount | null = null;
let pageArtistId: string | null = null;
let change: PageAccountChange | null = null;
let installed = false;
const typedFields = new Set<HTMLElement>();
const listeners = new Set<() => void>();

/** A newly opened page was rendered for `next`, so the tab now belongs to it. */
export function openPageAccount(next: PageAccount): void {
  if (typeof window === 'undefined') return;
  if (pageAccount?.accountId === next.accountId) return;
  pageAccount = next;
  pageArtistId = null;
  change = null;
  typedFields.clear();
  install();
}

/** A server update for someone else must not quietly take an open page over. */
export function observePageAccount(accountId: string): void {
  if (pageAccount && pageAccount.accountId !== accountId) {
    reportPageAccountChange('account-changed', false);
  }
}

/** Signing out removes the page, and what was typed must not outlive it. */
export function forgetTypedText(): void {
  typedFields.clear();
}

/** The artist follows the page: onboarding and approval update it in place. */
export function setPageArtist(artistId: string | null): void {
  pageArtistId = artistId;
}

export function getPageAccountChange(): PageAccountChange | null {
  return change;
}

export function subscribePageAccountChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The same person signing in again keeps the same user id, so it is no change. */
export function observeSessionUser(sessionUserId: string | null): void {
  if (!sessionUserId || !pageAccount?.sessionUserId) return;
  if (sessionUserId !== pageAccount.sessionUserId) {
    reportPageAccountChange('account-changed', false);
  }
}

function reportPageAccountChange(
  reason: PageAccountRefusal,
  refused: boolean
): void {
  // Another account always wins, so an artist notice cannot keep its text.
  if (change && reason !== 'account-changed') return;
  const lostWrite = refused || change?.refused === true;
  if (change?.reason === reason && change.refused === lostWrite) return;
  change =
    reason === 'artist-changed'
      ? { reason, refused: lostWrite, unsavedText: collectTypedText() }
      : { reason, refused: lostWrite };
  typedFields.clear();
  for (const listener of listeners) listener();
}

function rememberTypedField(event: Event): void {
  const field = event.target;
  if (!(field instanceof HTMLElement)) return;
  if (field instanceof HTMLInputElement && !isTextInput(field)) return;
  typedFields.add(field);
}

function isTextInput(field: HTMLInputElement): boolean {
  return ['text', 'search', 'email', 'url', 'tel'].includes(field.type);
}

function collectTypedText(): string | null {
  const values: string[] = [];
  for (const field of typedFields) {
    if (!field.isConnected) continue;
    const value =
      field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement
        ? field.value
        : (field.innerText ?? field.textContent ?? '');
    if (value.trim()) values.push(value.trim());
  }
  return values.length > 0 ? values.join('\n\n') : null;
}

function isSameOriginWrite(input: RequestInfo | URL, init?: RequestInit) {
  const request = input instanceof Request ? input : null;
  const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') return false;
  const url = new URL(request?.url ?? String(input), window.location.href);
  return url.origin === window.location.origin;
}

/**
 * Server actions give callers no way to add a header, and there are many
 * callers. Adding it to this page's own writes keeps one owner for all of them.
 */
function install(): void {
  if (installed) return;
  installed = true;
  document.addEventListener('input', rememberTypedField, true);

  const send = window.fetch;
  window.fetch = async (input, init) => {
    if (!pageAccount || !isSameOriginWrite(input, init)) {
      return send.call(window, input, init);
    }
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined)
    );
    headers.set(PAGE_ACCOUNT_HEADER, pageAccount.accountId);
    if (pageArtistId) headers.set(PAGE_ARTIST_HEADER, pageArtistId);

    const response = await send.call(window, input, { ...init, headers });
    if (!response.ok && headers.has('next-action')) {
      const refusal = findPageAccountRefusal(
        await response
          .clone()
          .text()
          .catch(() => '')
      );
      if (refusal) reportPageAccountChange(refusal, true);
    }
    return response;
  };
}
