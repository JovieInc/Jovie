// @coverage-via apps/web/components/features/auth/AuthShell.test.tsx
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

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
  const methodRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const handleOtpStepChange = useCallback(
    (active: boolean) => {
      setCodeStepActive(active);
      onOtpStepChange?.(active);
    },
    [onOtpStepChange]
  );
  const openStep = useCallback(() => setOpen(true), []);
  const closeStep = useCallback(() => {
    returnFocus.current = true;
    setOpen(false);
  }, []);
  useEffect(() => {
    if (open || !returnFocus.current) return;
    returnFocus.current = false;
    methodRef.current?.focus();
  }, [open]);

  return {
    separate,
    showMethods: !separate || !open,
    showEmailForm: !separate || open,
    showBack: separate && !codeStepActive,
    methodRef,
    openStep,
    closeStep,
    handleOtpStepChange,
  };
}
