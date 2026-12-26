'use client';

import dynamic from 'next/dynamic';

// Only rooms with sending configured need the composer and its recipient menu.
// Keep SSR so the form is present at first paint in those rooms.
export const RoomComposer = dynamic(() =>
  import('@/components/features/agent-room/AgentRoomComposer').then(
    module => module.AgentRoomComposer
  )
);
