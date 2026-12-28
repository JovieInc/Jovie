'use client';

import { useEffect } from 'react';
import {
  forgetStep,
  keepStep,
  keptStep,
  SIGN_IN_CODE_STEP,
} from '@/lib/flows/kept-step';

/** The code itself lasts ten minutes, so its step does too. */
const CODE_LASTS_MS = 10 * 60_000;

export function keepCodeStep(email: string): void {
  keepStep(SIGN_IN_CODE_STEP, { email }, CODE_LASTS_MS);
}

export function forgetCodeStep(): void {
  forgetStep(SIGN_IN_CODE_STEP);
}

/**
 * Opens the code step someone left. After mount, so the server's HTML still
 * matches. Page setup keeps its own step, so it passes `false`.
 */
export function useKeptCodeStep(
  enabled: boolean,
  setEmail: (email: string) => void,
  setStep: (step: 'code') => void
): void {
  useEffect(() => {
    if (!enabled) return;
    const email = keptStep(SIGN_IN_CODE_STEP)?.email;
    if (!email) return;
    setEmail(email);
    setStep('code');
  }, [enabled, setEmail, setStep]);
}
