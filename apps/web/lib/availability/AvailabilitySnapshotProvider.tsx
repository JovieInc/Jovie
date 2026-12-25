'use client';

import { createContext, useContext, useMemo } from 'react';
import type { AvailabilitySnapshot } from './doors';
import type { DoorVisibilityContext } from './visibility';

const AvailabilitySnapshotContext = createContext<AvailabilitySnapshot | null>(
  null
);

/**
 * Hands the server's availability snapshot (`getRegisteredDoorSnapshot`) to
 * client nav and menus (JOV-17792). Without a provider every registered door
 * stays hidden; grandfathered and core doors never need one.
 */
export function AvailabilitySnapshotProvider({
  snapshot,
  children,
}: {
  readonly snapshot: AvailabilitySnapshot;
  readonly children: React.ReactNode;
}) {
  return (
    <AvailabilitySnapshotContext.Provider value={snapshot}>
      {children}
    </AvailabilitySnapshotContext.Provider>
  );
}

export function useDoorVisibility(): DoorVisibilityContext {
  const snapshot = useContext(AvailabilitySnapshotContext);
  return useMemo(() => ({ snapshot }), [snapshot]);
}
