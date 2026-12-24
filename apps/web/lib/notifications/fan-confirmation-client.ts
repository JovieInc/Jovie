'use client';

import { useEffect, useState } from 'react';
import type { NotificationSubscribeResponse } from '@/types/notifications';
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
  resend?: Resend;
  resendAt?: number;
};
const pending = new Map<string, State>();
const changed = 'jovie:fan-confirmation';
const key = (artist: string) => `fan-confirmation:${artist}`;

function save(artist: string, state?: State) {
  forgetFanLink();
  if (state) pending.set(artist, state);
  else pending.delete(artist);
  try {
    if (state?.receipt) sessionStorage.setItem(key(artist), state.receipt);
    else sessionStorage.removeItem(key(artist));
  } catch {}
  window.dispatchEvent(new Event(changed));
}

export function rememberSignup(
  artist: string,
  result: NotificationSubscribeResponse,
  resend: Resend
) {
  save(artist, {
    view: result.emailDispatched ? 'pending' : 'failed',
    receipt: result.confirmationReceipt,
    resend,
    resendAt: Date.now() + 30000,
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
  });
  const data = await response.json();
  if (response.ok && (data.state === 'confirmed' || data.state === 'pending'))
    return data;
  if (response.status === 400 && data.state === 'invalid') return data;
  throw new Error('Could not check confirmation');
}

export function useFanConfirmation(artist: string) {
  const [state, setState] = useState<State>();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!artist) return;
    const token = currentFanLink();
    if (token) pending.set(artist, { view: 'confirm', token });
    else if (!pending.has(artist)) {
      try {
        const receipt = sessionStorage.getItem(key(artist));
        if (receipt) pending.set(artist, { view: 'pending', receipt });
      } catch {}
    }
    const read = () => setState(pending.get(artist));
    const onHashChange = () => {
      const next = currentFanLink();
      if (!next) return;
      pending.set(artist, { view: 'confirm', token: next });
      read();
    };
    const refresh = async () => {
      const entry = pending.get(artist);
      if (!entry?.receipt || entry.view === 'sending' || document.hidden)
        return;
      try {
        const result = await check(artist, entry.receipt, 'status');
        if (pending.get(artist) !== entry) return;
        if (result.state === 'invalid') save(artist);
        else if (result.state === 'confirmed')
          save(artist, { view: 'confirmed', receipt: entry.receipt });
      } catch {}
    };
    read();
    void refresh();
    window.addEventListener(changed, read);
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener(changed, read);
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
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
    if (!state?.token || pending.get(artist) !== state) return;
    const saving: State = { ...state, view: 'saving' };
    pending.set(artist, saving);
    setState(saving);
    try {
      const result = await check(artist, state.token, 'confirm');
      if (pending.get(artist) === saving)
        save(artist, { view: result.state, receipt: result.receipt });
    } catch {
      if (pending.get(artist) === saving)
        save(artist, { ...state, view: 'retry' });
    }
  }
  async function resend() {
    if (
      !state?.resend ||
      !ready ||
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
        rememberSignup(artist, response, state.resend);
      else save(artist, { view: 'confirmed', receipt: state.receipt });
    } catch {
      if (pending.get(artist) === sending)
        save(artist, {
          ...state,
          view: 'failed',
          resendAt: Date.now() + 30000,
        });
    }
  }
  return {
    view: state?.view,
    confirm,
    resend: state?.resend && ready ? resend : undefined,
    dismiss: () => save(artist),
  };
}
