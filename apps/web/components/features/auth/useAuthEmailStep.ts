// @coverage-via apps/web/components/features/auth/AuthShell.test.tsx
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { keptStep, SIGN_IN_CODE_STEP } from '@/lib/flows/kept-step';

/**
 * Pen odZZY (JOV-17935): full auth pages list email as a third method row
 * that opens its own step; Back returns focus to that row. Overlays keep the
 * inline field the onboarding chat CTA fills, so `separate` is false there.
 */
export function useAuthEmailStep({
  separate,
  initialEmailAddress,
  onOtpStepChange,
}: Readonly<{
  separate: boolean;
  initialEmailAddress?: string;
  onOtpStepChange?: (active: boolean) => void;
}>) {
  const [open, setOpen] = useState(Boolean(initialEmailAddress?.trim()));
  const [codeStepActive, setCodeStepActive] = useState(false);
  const methodNode = useRef<HTMLButtonElement | null>(null);
  const formSlotNode = useRef<HTMLDivElement | null>(null);
  // Callback refs keep the returned object free of ref reads during render.
  const bindMethod = useCallback((node: HTMLButtonElement | null) => {
    methodNode.current = node;
  }, []);
  const bindFormSlot = useCallback((node: HTMLDivElement | null) => {
    formSlotNode.current = node;
  }, []);
  const focusOnOpen = useRef(false);
  const returnFocus = useRef(false);
  const handleOtpStepChange = useCallback(
    (active: boolean) => {
      setCodeStepActive(active);
      onOtpStepChange?.(active);
    },
    [onOtpStepChange]
  );
  // The code step they left opens again after a reload.
  useEffect(() => {
    if (separate && keptStep(SIGN_IN_CODE_STEP)) setOpen(true);
  }, [separate]);
  const openStep = useCallback(() => {
    focusOnOpen.current = true;
    setOpen(true);
  }, []);
  const closeStep = useCallback(() => {
    returnFocus.current = true;
    setOpen(false);
  }, []);
  useEffect(() => {
    if (open && focusOnOpen.current) {
      focusOnOpen.current = false;
      formSlotNode.current?.querySelector('input')?.focus();
    } else if (!open && returnFocus.current) {
      returnFocus.current = false;
      methodNode.current?.focus();
    }
  }, [open]);

  return {
    separate,
    showMethods: !separate || !open,
    showEmailForm: !separate || open,
    showBack: separate && !codeStepActive,
    bindMethod,
    bindFormSlot,
    openStep,
    closeStep,
    handleOtpStepChange,
  };
}
