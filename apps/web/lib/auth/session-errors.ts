/** Shared error messages for auth/profile resolution. Used by route guards. */
export const SESSION_ERRORS = {
  USER_NOT_FOUND: 'User not found',
  PROFILE_NOT_FOUND: 'Profile not found',
  UNAUTHORIZED: 'Unauthorized',
} as const;

export class UnauthorizedSessionError extends Error {
  constructor() {
    super(SESSION_ERRORS.UNAUTHORIZED);
    this.name = 'UnauthorizedSessionError';
  }
}
