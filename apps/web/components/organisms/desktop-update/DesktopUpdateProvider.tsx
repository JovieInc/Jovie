'use client';

import dynamic from 'next/dynamic';
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { banner } from '@/components/feedback/banner-store';
import {
  type DesktopUpdateViewState,
  useDesktopUpdate,
} from '@/lib/desktop/desktop-updates';

/**
 * JOV-12023: the update modal (radix dialog, download progress, lucide icons)
 * is desktop-only; #24725 named this provider the other remaining eager edge.
 * Deferring the import keeps that graph out of every browser tab's initial
 * chunks. The modal renders only when the update bridge is supported.
 */
const DesktopUpdateModal = dynamic(() =>
  import('./DesktopUpdateModal').then(mod => ({
    default: mod.DesktopUpdateModal,
  }))
);

export interface DesktopUpdateContextValue {
  readonly state: DesktopUpdateViewState;
  /** Open the update modal from the Update menu item. */
  readonly openModal: () => void;
}

const DesktopUpdateContext = createContext<DesktopUpdateContextValue | null>(
  null
);

export function useDesktopUpdateContext(): DesktopUpdateContextValue | null {
  return useContext(DesktopUpdateContext);
}

/**
 * Updates stay in the sidebar until the person opens their details. A passive
 * availability or progress event must never interrupt typing or trap focus.
 * Unsupported web builds render only their children.
 */
export function DesktopUpdateProvider({
  children,
}: {
  readonly children: ReactNode;
}) {
  const update = useDesktopUpdate();
  const [open, setOpen] = useState(false);

  const activeNotice = useSyncExternalStore(
    banner.subscribe,
    banner.getActiveBanner,
    () => null
  );
  const state = update.state;
  const hasDetails =
    state.state === 'available' ||
    state.state === 'downloading' ||
    state.state === 'ready' ||
    state.state === 'error';
  useEffect(() => {
    // Checking may still complete an explicit request. A terminal phase
    // ends it, so a later passive update cannot reopen the old request.
    if (open && !hasDetails && state.state !== 'checking') setOpen(false);
  }, [open, hasDetails, state.state]);
  useEffect(() => {
    // Only a visible details phase can occupy the shared notice slot.
    if (open && hasDetails)
      banner.show({
        id: 'desktop-update-modal',
        title: 'Update Jovie',
        priority: 1100,
        placement: 'modal',
      });
    return () => banner.dismiss('desktop-update-modal');
  }, [open, hasDetails]);

  const value = useMemo<DesktopUpdateContextValue>(
    () => ({
      state,
      openModal: () => {
        // An explicit request can surface details above a queued notice.
        setOpen(true);
      },
    }),
    [state]
  );

  return (
    <DesktopUpdateContext.Provider value={value}>
      {children}
      {state.state !== 'unsupported' ? (
        <DesktopUpdateModal
          open={open && activeNotice?.id === 'desktop-update-modal'}
          state={state}
          onDownload={update.download}
          onInstall={update.install}
          onRetry={update.check}
          onLater={() => setOpen(false)}
        />
      ) : null}
    </DesktopUpdateContext.Provider>
  );
}
