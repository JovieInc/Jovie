'use client';

import { createContext, type ReactNode, useContext, useState } from 'react';
import { DesktopUpdateProvider } from '@/components/organisms/desktop-update/DesktopUpdateProvider';
import {
  useDesktopUpdate,
  useIsElectronRuntime,
} from '@/lib/desktop/electron-bridge';
import { env } from '@/lib/env-client';
import { useVersionMonitor } from '@/lib/hooks/useVersionMonitor';
import { getVersionUpdateTitle } from './getVersionUpdateTitle';
import { RuntimeUpdatePill } from './RuntimeUpdatePill';

interface RuntimeUpdate {
  readonly available: boolean;
  readonly busy: boolean;
  readonly title: string;
  readonly description: string;
  readonly apply: () => void;
}
const RuntimeUpdateContext = createContext<RuntimeUpdate | null>(null);

/**
 * Keep updater events alive across routes. The desktop dock owns its
 * action, while the web shell exposes reload outside the route content.
 */
export function RuntimeUpdateProvider({
  children,
}: {
  readonly children: ReactNode;
}) {
  const isDesktop = useIsElectronRuntime();
  const desktop = useDesktopUpdate();
  const web = useVersionMonitor({
    enabled: !isDesktop && !env.IS_TEST && !env.IS_E2E,
  });
  const [applying, setApplying] = useState(false);
  const available =
    desktop.available || desktop.downloaded || (!isDesktop && web.hasMismatch);
  const downloading = desktop.available && !desktop.downloaded;
  const busy = applying || downloading;
  const title = applying
    ? 'Updating Jovie…'
    : downloading
      ? 'Downloading Jovie update…'
      : isDesktop
        ? 'Restart Jovie to update'
        : 'Reload Jovie to update';
  const description = applying
    ? 'Installing the update and restarting Jovie…'
    : downloading
      ? 'The update will be ready to install when the download completes.'
      : isDesktop
        ? 'Install the available update when you are ready.'
        : `${getVersionUpdateTitle(web.mismatchInfo?.newVersion)}. Reload when ready.`;
  const apply = () => {
    if (!available || busy) return;
    setApplying(true);
    if (isDesktop) {
      void desktop
        .install()
        .then(started => {
          if (!started) setApplying(false);
        })
        .catch(() => setApplying(false));
    } else globalThis.location.reload();
  };
  return (
    <RuntimeUpdateContext.Provider
      value={{ available, busy, title, description, apply }}
    >
      <DesktopUpdateProvider>{children}</DesktopUpdateProvider>
      {/* Always mounted, so screen readers announce the update when the text
          arrives; a live region inserted with its content is often missed. */}
      <p role='status' className='sr-only' data-testid='runtime-update-status'>
        {available ? title : ''}
      </p>
      {available && !isDesktop ? (
        <RuntimeUpdatePill
          title={title}
          description={description}
          busy={busy}
          onApply={apply}
        />
      ) : null}
    </RuntimeUpdateContext.Provider>
  );
}
export function useRuntimeUpdate() {
  return useContext(RuntimeUpdateContext);
}
