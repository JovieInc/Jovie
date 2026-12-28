'use client';

import { useEffect, useState } from 'react';
import type { NotificationSubscribeResponse } from '@/types/notifications';
import { fanConfirmationKey } from './alert-memory';
import { currentFanLink, forgetFanLink } from './fan-link-fragment';

type Resend = () => Promise<NotificationSubscribeResponse>;
type View =
  | 'confirm'
  | 'saving'
  | 'pending'
  | 'confirmed'
  | 'invalid'
  | 'failed'
  | 'retry'
  | 'sending';
type State = {
  view: View;
  receipt?: string;
  token?: string;
  email?: string;
  /** Where the link went, kept so a reload can still show and fix it. */
  sentTo?: string;
  already?: boolean;
  canShare?: boolean;
  inSheet?: boolean;
  resend?: Resend;
  resendAt?: number;
};
const pending = new Map<string, State>();
export const fanLinkOpened = 'jovie:fan-link-opened';
const changed = 'jovie:fan-confirmation';

const sentToKey = (artist: string) => `${fanConfirmationKey(artist)}:sent-to`;

/** The address waiting for its link to be opened, also after a reload. */
export function waitingAddress(artist: string): string | undefined {
  const entry = pending.get(artist);
  if (entry && entry.view !== 'pending') return;
  if (entry?.sentTo) return entry.sentTo;
  try {
    if (sessionStorage.getItem(fanConfirmationKey(artist)))
      return sessionStorage.getItem(sentToKey(artist)) ?? undefined;
  } catch {}
}

function save(artist: string, state?: State) {
  if (state) pending.set(artist, state);
  else pending.delete(artist);
  try {
    if (state?.receipt)
      sessionStorage.setItem(fanConfirmationKey(artist), state.receipt);
    else sessionStorage.removeItem(fanConfirmationKey(artist));
    if (state?.receipt && state.sentTo)
      sessionStorage.setItem(sentToKey(artist), state.sentTo);
    else sessionStorage.removeItem(sentToKey(artist));
  } catch {}
  window.dispatchEvent(new Event(changed));
}

/** Start over: nothing is waiting for this artist any more. */
export function forgetSignup(artist: string): void {
  save(artist);
}

export function rememberSignup(
  artist: string,
  result: NotificationSubscribeResponse,
  resend: Resend,
  sheetEmail?: string,
  sentTo = sheetEmail
) {
  save(artist, {
    email: sheetEmail,
    sentTo,
    inSheet: Boolean(sheetEmail),
    view: result.emailDispatched ? 'pending' : 'failed',
    receipt: result.emailDispatched ? result.confirmationReceipt : undefined,
    resend,
    resendAt: result.emailDispatched ? Date.now() + 30000 : undefined,
  });
}

async function check(
  artist: string,
  token: string,
  action: 'status' | 'confirm'
) {
  const response = await fetch('/api/notifications/confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ artist, token, action }),
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json();
  if (
    response.ok &&
    (data.state === 'confirmed' ||
      (action === 'status' && data.state === 'pending'))
  )
    return data;
  if (response.status === 400 && data.state === 'invalid') return data;
  throw new Error('Could not check confirmation');
}

async function confirmLink(artist: string, entry: State) {
  if (!entry.token || pending.get(artist) !== entry) return;
  const saving: State = { ...entry, view: 'saving' };
  save(artist, saving);
  try {
    const result = await check(artist, entry.token, 'confirm');
    if (pending.get(artist) === saving)
      save(artist, {
        view: result.state,
        receipt: result.receipt,
        already: result.already,
        email: result.email,
        canShare: result.canShare,
      });
  } catch {
    if (pending.get(artist) === saving)
      save(artist, { ...entry, view: 'retry' });
  }
}

export function useFanConfirmation(artist: string) {
  const [state, setState] = useState<State>();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!artist) return;
    if (!pending.has(artist)) {
      try {
        const receipt = sessionStorage.getItem(fanConfirmationKey(artist));
        if (receipt)
          pending.set(artist, {
            view: 'pending',
            receipt,
            sentTo: waitingAddress(artist),
          });
      } catch {}
    }
    const read = () => setState(pending.get(artist));
    const refresh = async () => {
      const entry = pending.get(artist);
      if (
        document.hidden ||
        document.visibilityState === 'hidden' ||
        ('prerendering' in document && document.prerendering)
      )
        return;
      // Visibility is never consent. Only poll the initiating browser's receipt.
      if (entry?.view !== 'pending' && entry?.view !== 'failed') return;
      if (!entry.receipt) return;
      try {
        const result = await check(artist, entry.receipt, 'status');
        if (pending.get(artist) !== entry) return;
        if (result.state === 'invalid') save(artist);
        else if (result.state === 'confirmed')
          save(artist, {
            view: 'confirmed',
            receipt: entry.receipt,
            email: entry.email,
            inSheet: entry.inSheet,
          });
      } catch {}
    };
    const readLink = () => {
      const token = currentFanLink();
      if (!token) return false;
      forgetFanLink();
      if (pending.get(artist)?.token === token) return false;
      window.dispatchEvent(new Event(fanLinkOpened));
      save(artist, { view: 'confirm', token });
      return true;
    };
    const onHashChange = () => {
      if (readLink()) void refresh();
    };
    window.addEventListener(changed, read);
    if (!readLink()) read();
    void refresh();
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    document.addEventListener('prerenderingchange', refresh);
    return () => {
      window.removeEventListener(changed, read);
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      document.removeEventListener('prerenderingchange', refresh);
    };
  }, [artist]);

  useEffect(() => {
    setReady(false);
    if (!state?.resendAt) return;
    const timer = setTimeout(
      () => setReady(true),
      Math.max(0, state.resendAt - Date.now())
    );
    return () => clearTimeout(timer);
  }, [state?.resendAt]);

  async function confirm() {
    if (
      (state?.view === 'confirm' || state?.view === 'retry') &&
      !document.hidden &&
      document.visibilityState === 'visible' &&
      window.self === window.top &&
      !('prerendering' in document && document.prerendering)
    ) {
      await confirmLink(artist, state);
    }
  }
  async function resend() {
    if (
      !state?.resend ||
      (!ready && state.view !== 'failed') ||
      Date.now() < (state.resendAt ?? 0) ||
      pending.get(artist) !== state
    )
      return;
    const sending: State = { ...state, view: 'sending' };
    save(artist, sending);
    try {
      const response = await state.resend();
      if (pending.get(artist) !== sending) return;
      if (response.pendingConfirmation)
        rememberSignup(artist, response, state.resend, undefined, state.sentTo);
      else save(artist, { view: 'confirmed', receipt: state.receipt });
    } catch {
      if (pending.get(artist) === sending)
        save(artist, {
          ...state,
          view: 'failed',
          resendAt: undefined,
        });
    }
  }
  return {
    view: state?.view,
    email: state?.email,
    sentTo: state?.sentTo,
    /** A reload drops the resend; the sign-up sheet can send again. */
    reopen: state?.view === 'pending' && !state.resend,
    canShare: state?.canShare,
    already: state?.already,
    inSheet: state?.inSheet,
    confirm,
    resend:
      state?.resend && (state.view === 'failed' || ready) ? resend : undefined,
    dismiss: () => save(artist),
  };
}
