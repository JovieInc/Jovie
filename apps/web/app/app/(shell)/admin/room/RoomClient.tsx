'use client';

import dynamic from 'next/dynamic';

// Keep the TanStack grid outside the initial admin route bundle.
export const RoomClient = dynamic(
  () =>
    import('@/components/features/agent-room/AgentRoom').then(
      mod => mod.AgentRoom
    ),
  {
    ssr: false,
    loading: () => (
      <p className='text-app text-secondary-token' role='status'>
        Loading fleet activity…
      </p>
    ),
  }
);
