// Storybook has no Next.js server-action transport. Keep the real picker and
// query hooks, with deterministic empty catalog responses at that boundary.
import { fn } from 'storybook/test';

export async function loadReleaseMatrix() {
  return [];
}
export async function loadTourDates() {
  return [];
}
export async function loadReleaseEntity() {
  return null;
}
export const loadReleaseMatrixForProfile = loadReleaseMatrix;
export const loadArchivedReleaseMatrixForProfile = loadReleaseMatrix;
export const loadUpcomingTourDates = loadTourDates;
export const loadTourDatesForActiveProfile = loadTourDates;
export const loadReleaseEntityForProfile = loadReleaseEntity;
export async function checkBandsintownConnection() {
  return { connected: false };
}
async function unavailableMutation() {
  throw new Error('Catalog mutations are unavailable in Storybook');
}
export const saveBandsintownApiKey = unavailableMutation;
export const removeBandsintownApiKey = unavailableMutation;
export const connectBandsintownArtist = unavailableMutation;
export const syncFromBandsintown = unavailableMutation;
export const createTourDate = unavailableMutation;
export const updateTourDate = unavailableMutation;
export const deleteTourDate = unavailableMutation;
export const disconnectBandsintown = unavailableMutation;

type TourDateReviewActions =
  typeof import('@/app/app/(shell)/dashboard/tour-dates/events-actions');

const unavailableReviewMutation: TourDateReviewActions['confirmEvent'] =
  async () => ({ ok: false, reason: 'unauthorized' });

// Recovery stories opt in to presentation-only results; other stories retain
// the unavailable default. The real query hook and consumer stay mounted.
export const confirmEvent = fn<TourDateReviewActions['confirmEvent']>(
  unavailableReviewMutation
);
export const rejectEvent = fn<TourDateReviewActions['rejectEvent']>(
  unavailableReviewMutation
);
export const undoRejectEvent = fn<TourDateReviewActions['undoRejectEvent']>(
  unavailableReviewMutation
);

type EventsReviewActions =
  typeof import('@/app/app/(shell)/dashboard/tour-dates/events-actions');

export const confirmEvents = fn<EventsReviewActions['confirmEvents']>();
export const rejectEvents = fn<EventsReviewActions['rejectEvents']>();
