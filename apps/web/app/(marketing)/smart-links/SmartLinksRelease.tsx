'use client';

import {
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useState,
} from 'react';
import { DEMO_ARTIST_IVO_LINDQVIST } from '@/data/demoArtists';
import { LIVE_EXAMPLE_HREF } from '@/data/marketing/smartLinksPageCopy';
import { SMART_LINKS_SERVICES } from './smartLinksServices';

/**
 * The shared demo artist's lead release (JOV-17951). The dial opens the
 * live example smart link, so the action stays real.
 */
const [LEAD] = DEMO_ARTIST_IVO_LINDQVIST.releases;
if (!LEAD) throw new Error('Demo release missing.');

export const SMART_LINKS_RELEASE = {
  title: LEAD.title,
  art: LEAD.src,
  href: LIVE_EXAMPLE_HREF,
} as const;

type SmartLinksDialState = Readonly<{
  /** The service the dial points at; the route shows its path. */
  selectedId: string;
  /** The service the visitor picked. */
  preferredId: string | null;
  choose: (id: string) => void;
}>;

const SmartLinksDialContext = createContext<SmartLinksDialState>({
  selectedId: SMART_LINKS_SERVICES[0].id,
  preferredId: null,
  choose: () => {},
});

/** Shares the dial's choice with the route's places in the hero. */
export function SmartLinksReleaseProvider({
  children,
}: Readonly<{ children: ReactNode }>) {
  const [selectedId, setSelectedId] = useState<string>(
    SMART_LINKS_SERVICES[0].id
  );
  const [preferredId, setPreferredId] = useState<string | null>(null);
  const value = useMemo(
    () => ({
      selectedId,
      preferredId,
      choose: (id: string) => {
        setSelectedId(id);
        setPreferredId(id);
      },
    }),
    [selectedId, preferredId]
  );
  return (
    <SmartLinksDialContext.Provider value={value}>
      {children}
    </SmartLinksDialContext.Provider>
  );
}

export function useSmartLinksDial() {
  return useContext(SmartLinksDialContext);
}
