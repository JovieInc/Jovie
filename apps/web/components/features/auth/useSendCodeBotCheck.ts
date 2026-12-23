'use client';

import { createElement, type ReactNode, useCallback, useState } from 'react';
import {
  InvisibleTurnstile,
  type InvisibleTurnstileState,
} from '@/components/atoms/InvisibleTurnstile';
import {
  BOT_CHECK_TOKEN_HEADER,
  TURNSTILE_CLIENT_FAILURE_STATUSES,
  type TurnstileClientFailureStatus,
  unverifiedTurnstileToken,
} from '@/lib/turnstile/unverified-token';
import type {} from '@/lib/turnstile/window';

/**
 * Header value for the log-only send-code bot check (JOV-17917): the
 * Turnstile token when the widget produced one, otherwise a marker naming
 * the widget state. The send never waits for the widget.
 */
export function botCheckHeaderValue(
  token: string,
  status: InvisibleTurnstileState['status']
): string {
  if (token) return token;
  const failure = (
    TURNSTILE_CLIENT_FAILURE_STATUSES as readonly string[]
  ).includes(status)
    ? (status as TurnstileClientFailureStatus)
    : 'error';
  return unverifiedTurnstileToken(failure);
}

export interface SendCodeBotCheck {
  /** Invisible widget; render it at the same position in every step. */
  readonly widget: ReactNode;
  /** Headers for one send. Spends the current token and mints the next. */
  readonly takeHeaders: () => Record<string, string>;
}

export function useSendCodeBotCheck(): SendCodeBotCheck {
  const [token, setToken] = useState('');
  const [status, setStatus] =
    useState<InvisibleTurnstileState['status']>('loading');
  const [resetSignal, setResetSignal] = useState(0);
  const handleState = useCallback((state: InvisibleTurnstileState) => {
    setStatus(state.status);
  }, []);
  const takeHeaders = useCallback(() => {
    if (token) {
      setToken('');
      setResetSignal(signal => signal + 1);
    }
    return { [BOT_CHECK_TOKEN_HEADER]: botCheckHeaderValue(token, status) };
  }, [status, token]);

  return {
    widget: createElement(InvisibleTurnstile, {
      onToken: setToken,
      onStateChange: handleState,
      resetSignal,
    }),
    takeHeaders,
  };
}
