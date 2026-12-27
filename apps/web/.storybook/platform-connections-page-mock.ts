import type { AdminPlatformConnectionsData } from '@/app/app/(shell)/admin/platform-connections/platform-connections-data';

export const connectedAccount = {
  spotifyStatus: {
    connected: true,
    healthy: true,
    source: 'database',
    clerkUserId: 'user_1',
    accountLabel: 'Jovie Publisher',
    approvedScopes: [],
    missingScopes: [],
    updatedAt: '2026-08-18T12:00:00.000Z',
    updatedByUserId: null,
    error: null,
  },
  currentUser: {
    hasSpotify: true,
    label: 'Jovie Publisher',
    missingScopes: [],
  },
} satisfies AdminPlatformConnectionsData;

export async function requireCurrentAdminPageAccess() {
  return 'user_1';
}

export async function loadAdminPlatformConnectionsData() {
  return connectedAccount;
}
