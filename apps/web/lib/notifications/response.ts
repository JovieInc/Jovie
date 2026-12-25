import type {
  NotificationApiResponse,
  NotificationArtistEmailState,
  NotificationContactValues,
  NotificationContentPreferences,
  NotificationErrorCode,
  NotificationStatusResponse,
  NotificationSubscribeResponse,
  NotificationSubscriptionState,
  NotificationUnsubscribeResponse,
} from '@/types/notifications';

export type NotificationDomainResponse<T> = {
  status: number;
  body: NotificationApiResponse<T>;
};

export type NotificationDomainContext = {
  headers?: Headers;
};

export type NotificationSubscribeDomainResponse =
  NotificationDomainResponse<NotificationSubscribeResponse> & {
    audienceIdentified: boolean;
  };

/**
 * Build a generic error response with typed error code
 */
export const buildErrorResponse = (
  status: number,
  error: string,
  code: NotificationErrorCode,
  details?: Record<string, unknown>
): NotificationDomainResponse<never> => ({
  status,
  body: {
    success: false,
    error,
    code,
    details,
  },
});

/**
 * Build a subscribe-specific error response (includes audienceIdentified flag)
 */
export const buildSubscribeErrorResponse = (
  status: number,
  error: string,
  code: NotificationErrorCode,
  details?: Record<string, unknown>
): NotificationSubscribeDomainResponse => ({
  ...buildErrorResponse(status, error, code, details),
  audienceIdentified: false,
});

/**
 * Build a successful subscribe response
 */
export const buildSubscribeSuccessResponse = (
  audienceIdentified: boolean,
  emailDispatched: boolean,
  durationMs: number,
  pendingConfirmation = false,
  confirmationReceipt?: string
): NotificationSubscribeDomainResponse => ({
  status: 200,
  audienceIdentified,
  body: {
    success: true,
    message: pendingConfirmation
      ? 'Please check your email to confirm your subscription'
      : 'Subscription successful',
    emailDispatched,
    durationMs,
    pendingConfirmation,
    requiresOtp: false,
    confirmationReceipt,
  },
});

/**
 * SMS subscribes are never confirmed by the form post. The row (if any) stays
 * pending until the phone holder texts back a valid join code, so the response
 * is pending without an email OTP step.
 */
export const buildSmsPendingSubscribeResponse = (
  audienceIdentified: boolean
): NotificationSubscribeDomainResponse => ({
  status: 200,
  audienceIdentified,
  body: {
    success: true,
    message: 'Confirm by text message to finish subscribing',
    emailDispatched: false,
    // Constant on purpose: a suppressed number returns before any write, and a
    // real duration would reveal that through timing.
    durationMs: 0,
    pendingConfirmation: true,
    requiresOtp: false,
  },
});

/**
 * Build a non-enumerating successful unsubscribe response.
 */
export const buildUnsubscribeSuccessResponse =
  (): NotificationDomainResponse<NotificationUnsubscribeResponse> => ({
    status: 200,
    body: {
      success: true,
      // Preserve the response shape without disclosing whether a row existed.
      removed: 1,
      message: 'Unsubscription request processed',
    },
  });

/**
 * Build a successful status response
 */
export const buildStatusSuccessResponse = (
  channels: NotificationSubscriptionState,
  details: NotificationContactValues,
  contentPreferences?: NotificationContentPreferences,
  artistEmail?: NotificationArtistEmailState,
  artistPhoneOptedIn?: boolean
): NotificationDomainResponse<NotificationStatusResponse> => ({
  status: 200,
  body: {
    success: true,
    channels,
    details,
    ...(contentPreferences ? { contentPreferences } : {}),
    ...(channels.sms ? { artistPhoneOptedIn } : {}),
    ...(artistEmail ? { artistEmail } : {}),
  },
});

/**
 * Standard error responses for common cases
 */
export const buildInvalidRequestResponse = () =>
  buildErrorResponse(400, 'Invalid request data', 'invalid_request');

export const buildNotFoundResponse = (entity: string) =>
  buildErrorResponse(404, `${entity} not found`, 'not_found');

export const buildValidationErrorResponse = (message: string) =>
  buildErrorResponse(400, message, 'validation_error');

export const buildMissingIdentifierResponse = (message: string) =>
  buildErrorResponse(400, message, 'missing_identifier');

export const buildServerErrorResponse = () =>
  buildErrorResponse(500, 'Server error', 'server_error');

/**
 * Subscribe-specific error shortcut responses
 */
export const buildSubscribeValidationError = (message?: string) =>
  buildSubscribeErrorResponse(
    400,
    message ?? 'Invalid request data',
    'validation_error'
  );

export const buildSubscribeNotFoundError = () =>
  buildSubscribeErrorResponse(404, 'Artist not found', 'not_found');

export const buildSubscribeServerError = () =>
  buildSubscribeErrorResponse(
    500,
    'We couldn’t turn on notifications. Try again in a moment.',
    'server_error'
  );
