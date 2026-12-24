import { APICallError } from 'ai';
import { describe, expect, it } from 'vitest';

import {
  extractErrorMetadata,
  getErrorType,
  getNextStepMessage,
  getPreferredErrorMessage,
  getUserFriendlyMessage,
  messagePartsIncludeFailedTool,
  shouldSuppressChatPauseForToolFailure,
} from '@/components/jovie/utils';
import { GATEWAY_BUDGET_EXCEEDED_USER_MESSAGE } from '@/lib/ai/gateway-errors';

describe('extractErrorMetadata', () => {
  it('infers AUTH_REQUIRED from a 401 Unauthorized JSON body', () => {
    const err = new Error(
      JSON.stringify({
        error: 'Unauthorized',
        requestId: '21f5b81f-31bb-4e48-98d0-85d160954836',
      })
    );

    expect(extractErrorMetadata(err)).toEqual({
      errorCode: 'AUTH_REQUIRED',
      requestId: '21f5b81f-31bb-4e48-98d0-85d160954836',
    });
  });

  it('parses metadata from JSON error message', () => {
    const err = new Error(
      JSON.stringify({
        error: 'Rate limit exceeded',
        retryAfter: 42,
        errorCode: 'RATE_LIMITED',
        requestId: 'req_abc123',
      })
    );

    expect(extractErrorMetadata(err)).toEqual({
      retryAfter: 42,
      errorCode: 'RATE_LIMITED',
      requestId: 'req_abc123',
    });
  });

  it('uses structured fields when available', () => {
    const err = Object.assign(new Error('Server failed'), {
      retryAfter: 12,
      code: 'CHAT_STREAM_FAILED',
      requestId: 'req_structured',
    });

    expect(extractErrorMetadata(err)).toEqual({
      retryAfter: 12,
      errorCode: 'CHAT_STREAM_FAILED',
      requestId: 'req_structured',
    });
  });

  it('clamps negative retryAfter to minimum of 1', () => {
    const err = new Error(JSON.stringify({ retryAfter: -10 }));
    expect(extractErrorMetadata(err)).toEqual({ retryAfter: 1 });
  });

  it('clamps excessive retryAfter to maximum of 3600', () => {
    const err = new Error(JSON.stringify({ retryAfter: 99999 }));
    expect(extractErrorMetadata(err)).toEqual({ retryAfter: 3600 });
  });

  it('extracts metadata from prefixed JSON error messages', () => {
    const err = new Error(
      'Error: {"error":"Rate limit exceeded","message":"You have reached your weekly AI message limit. Upgrade to Pro for 70 messages per week.","errorCode":"RATE_LIMITED","retryAfter":3600,"requestId":"req_rate_limit"}'
    );

    expect(extractErrorMetadata(err)).toEqual({
      retryAfter: 3600,
      errorCode: 'RATE_LIMITED',
      requestId: 'req_rate_limit',
      message:
        'You have reached your weekly AI message limit. Upgrade to Pro for 70 messages per week.',
    });
  });
});

describe('chat error classification', () => {
  it('detects rate limits from status code', () => {
    const err = Object.assign(new Error('rate limited'), { status: 429 });
    expect(getErrorType(err)).toBe('rate_limit');
  });

  it('does not classify a 401 Unauthorized JSON body as a rate limit', () => {
    const err = new Error(
      JSON.stringify({
        error: 'Unauthorized',
        requestId: '21f5b81f-31bb-4e48-98d0-85d160954836',
      })
    );
    expect(getErrorType(err)).toBe('unknown');
  });

  it('classifies AUTH_REQUIRED as unknown instead of rate_limit', () => {
    const err = Object.assign(new Error('Unauthorized'), {
      status: 401,
      code: 'AUTH_REQUIRED',
    });
    expect(getErrorType(err)).toBe('unknown');
  });

  it('builds polished rate limit copy with retry time', () => {
    expect(getUserFriendlyMessage('rate_limit', 19)).toBe(
      'Too many requests. Please wait 19 seconds.'
    );
  });
});

describe('getPreferredErrorMessage', () => {
  it('returns polished fallback for JSON-like transport errors', () => {
    const error = new Error(
      'Error: {"error":"Rate limit exceeded","errorCode":"RATE_LIMITED","retryAfter":3600}'
    );

    expect(
      getPreferredErrorMessage(error, 'rate_limit', {
        retryAfter: 3600,
        errorCode: 'RATE_LIMITED',
      })
    ).toBe('Too many requests. Please wait 3600 seconds.');
  });

  it('preserves plain-text server messages', () => {
    const error = new Error('Service is temporarily unavailable.');

    expect(getPreferredErrorMessage(error, 'server', {})).toBe(
      'Service is temporarily unavailable.'
    );
  });

  it('does not leak a gateway budget wall to the chat user', () => {
    const error = Object.assign(
      new Error(
        'API key budget exceeded. Current spend: $1.05, limit: $1.00. Please contact your administrator to increase the budget.'
      ),
      { name: 'GatewayInternalServerError' }
    );

    expect(getErrorType(error)).toBe('server');
    expect(getPreferredErrorMessage(error, 'server', {})).toBe(
      GATEWAY_BUDGET_EXCEEDED_USER_MESSAGE
    );
  });
});

describe('tool failure chat pause suppression', () => {
  it('detects failed tool parts in assistant messages', () => {
    expect(
      messagePartsIncludeFailedTool([
        {
          type: 'dynamic-tool',
          toolName: 'retouchImage',
          toolCallId: 'tool-1',
          state: 'output-error',
          errorText: 'Retouch is not provisioned for this account.',
        },
      ])
    ).toBe(true);
  });

  it('suppresses composer pause for recoverable tool stream errors', () => {
    const error = Object.assign(new Error('Retouch provider unavailable'), {
      code: 'TOOL_UNPROVISIONED',
    });

    expect(getErrorType(error)).toBe('tool');
    expect(shouldSuppressChatPauseForToolFailure(error, [])).toBe(true);
    expect(
      getUserFriendlyMessage('tool', undefined, 'TOOL_UNPROVISIONED')
    ).toContain('provisioned');
    expect(getNextStepMessage('tool', 'TOOL_UNPROVISIONED')).toContain(
      'workaround'
    );
  });
});

describe('insufficient-funds presentation', () => {
  it.each([
    [
      Object.assign(
        new Error('A positive credit balance is required to use AI Gateway.'),
        { name: 'GatewayInternalServerError', statusCode: 402 }
      ),
      'Jovie AI is currently unavailable. Please try again later.',
    ],
    [
      new Error(
        JSON.stringify({
          errorCode: 'AI_UNAVAILABLE',
          error: 'A positive credit balance is required to use AI Gateway.',
        })
      ),
      "Jovie can't reply right now. This isn't something you did. Your message is still here, so you can send it again later.",
    ],
  ])(
    'presents a server failure without leaking provider finance details',
    (error, expected) => {
      const type = getErrorType(error);
      expect(type).toBe('server');
      expect(
        getPreferredErrorMessage(error, type, extractErrorMetadata(error))
      ).toBe(expected);
    }
  );
});

describe('Summer founder identity errors from /api/chat', () => {
  it('falls back to the generic sentence when the body has no message', () => {
    const err = new Error(
      JSON.stringify({
        error: 'Founder Summer identity is not configured',
        requestId: 'req_summer',
      })
    );
    const type = getErrorType(err);

    expect(getPreferredErrorMessage(err, type, extractErrorMetadata(err))).toBe(
      getUserFriendlyMessage(type)
    );
  });

  it.each([
    [
      'Founder Summer identity is not configured',
      'SUMMER_FOUNDER_IDENTITY_UNCONFIGURED',
      "Summer isn't connected on this environment yet.",
    ],
    [
      'Founder Summer access required',
      'SUMMER_FOUNDER_ACCESS_REQUIRED',
      "This account isn't Summer's founder account.",
    ],
  ])(
    'shows the route sentence instead of the generic fallback for %s',
    (error, errorCode, message) => {
      // DefaultChatTransport throws an APICallError whose message is the
      // non-2xx response body.
      const responseBody = JSON.stringify({
        error,
        errorCode,
        message,
        requestId: 'req_summer',
      });
      const err = new APICallError({
        message: responseBody,
        url: '/api/chat',
        requestBodyValues: undefined,
        statusCode: errorCode.endsWith('UNCONFIGURED') ? 503 : 403,
        responseBody,
      });
      const type = getErrorType(err);
      const metadata = extractErrorMetadata(err);

      expect(metadata).toMatchObject({ errorCode, requestId: 'req_summer' });
      expect(getPreferredErrorMessage(err, type, metadata)).toBe(message);
    }
  );
});
