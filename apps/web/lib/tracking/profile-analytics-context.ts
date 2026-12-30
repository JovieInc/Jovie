'use client';

import { createContext, useContext } from 'react';

/**
 * False inside an embedded profile preview (dashboard, upgrade and
 * post-payment screens): a picture of the page is not a fan's visit, so no
 * visit, tip or engagement event may leave it.
 */
export const ProfileAnalyticsContext = createContext(true);

export function useProfileAnalyticsEnabled(): boolean {
  return useContext(ProfileAnalyticsContext);
}
