/** Timings for the O's status and update reveal. */
/** A check that ends sooner than this never shows. */
export const SIDEBAR_O_UPDATING_DELAY_MS = 400;
/** Once revealed, the status stays at least this long so it never flickers. */
export const SIDEBAR_O_UPDATING_MIN_MS = 600;
/** A real update waits this long before it shows, so a burst reads as one. */
export const SIDEBAR_O_UPDATE_REVEAL_MS = SIDEBAR_O_UPDATING_DELAY_MS;
/** An update stays at least this long before a newer one replaces it. */
export const SIDEBAR_O_UPDATE_MIN_MS = SIDEBAR_O_UPDATING_MIN_MS;
/** An update holds this long after it shows, then fades. */
export const SIDEBAR_O_SYNCED_HOLD_MS = 2400;
