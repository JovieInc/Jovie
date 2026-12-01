'use client';

import {
  createContext,
  createElement,
  lazy,
  Suspense,
  useCallback,
  useId,
  useMemo,
  useState,
} from 'react';
import { useBreakpointDown } from '@/hooks/useBreakpoint';
import type { OnboardingProfileBuilderState } from './onboardingProfileRailState';

export const OnboardingProfilePreviewDrawer = lazy(() =>
  import('./OnboardingProfilePreviewDrawer').then(module => ({
    default: module.OnboardingProfilePreviewDrawer,
  }))
);

export function useOnboardingProfilePreviewControls() {
  const id = useId();
  const isModal = useBreakpointDown('lg');
  const [isOpen, setIsOpen] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const open = useCallback(() => {
    setHasOpened(true);
    setIsOpen(true);
  }, []);
  const close = useCallback(() => setIsOpen(false), []);
  const ready = useCallback(() => setIsReady(true), []);
  return useMemo(
    () => ({
      id,
      isModal,
      isOpen,
      hasOpened,
      isLoading: !isReady,
      open,
      close,
      ready,
    }),
    [id, isModal, isOpen, hasOpened, isReady, open, close, ready]
  );
}

export type OnboardingProfilePreviewControls = ReturnType<
  typeof useOnboardingProfilePreviewControls
>;

export const OnboardingProfilePreviewContext =
  createContext<OnboardingProfilePreviewControls | null>(null);

export function renderOnboardingProfilePreview(
  controls: OnboardingProfilePreviewControls,
  state: OnboardingProfileBuilderState
) {
  if (!controls.hasOpened) return null;
  return createElement(
    Suspense,
    { fallback: null },
    createElement(OnboardingProfilePreviewDrawer, { controls, state })
  );
}
