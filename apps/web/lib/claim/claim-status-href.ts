import { APP_ROUTES } from '@/constants/routes';

/** Where an artist proves a claim is theirs and sees where it stands. */
export const CLAIM_STATUS_HREF = `${APP_ROUTES.CLAIM}?state=status`;

/** The steps again, for an artist who already told us where the code is. */
export const CLAIM_STEPS_HREF = `${CLAIM_STATUS_HREF}&step=code`;
