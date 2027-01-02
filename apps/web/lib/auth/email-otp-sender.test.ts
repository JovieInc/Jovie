import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vitest';

const { mockSendEmail, mockCaptureError, mockIsDeterministic } = vi.hoisted(
  () => ({
    mockSendEmail: vi.fn(),
    mockCaptureError: vi.fn(),
    mockIsDeterministic: vi.fn(),
  })
);

const ledger = vi.hoisted(() => ({
  beginOtpDelivery: vi.fn(),
  recordSendFailure: vi.fn(),
}));
vi.mock('./otp-delivery.server', () => ledger);
vi.mock('@/lib/email/send', () => ({ sendEmail: mockSendEmail }));
vi.mock('@/lib/email/templates/auth-otp', () => ({
  getAuthOtpFromEmail: () => 'Jovie <auth@example.test>',
  getAuthOtpSubject: () => 'Your Jovie code',
  getAuthOtpText: ({ otpCode }: { otpCode: string }) => `code ${otpCode}`,
  getAuthOtpHtml: ({ otpCode }: { otpCode: string }) => `<b>${otpCode}</b>`,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: mockCaptureError }));
vi.mock('./rate-limit-rules', () => ({
  isDeterministicTestOtpEmail: mockIsDeterministic,
}));

import { sendEmailOtp } from './email-otp-sender';

const input = { email: 'artist@jovie.test', type: 'sign-in', otp: '123456' };

type InfoSpy = MockInstance<typeof console.info>;

function loggedOutcomes(spy: InfoSpy): unknown[] {
  return spy.mock.calls
    .map(([line]: unknown[]) => String(line))
    .filter((line: string) => line.startsWith('[auth] email OTP send '))
    .map((line: string) =>
      JSON.parse(line.slice('[auth] email OTP send '.length))
    );
}

describe('sendEmailOtp', () => {
  let infoSpy: InfoSpy;

  beforeEach(() => {
    vi.resetAllMocks();
    mockIsDeterministic.mockReturnValue(false);
    infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    infoSpy.mockRestore();
  });

  it.each([
    'browse-ready+synthetic-prodcert-run12345@jov.ie',
    'browse-ready+clerk_test@jov.ie',
    // The prod smoke's admin readback fixture (Sentry JOVIE-WEB-10N).
    'browse-admin+clerk_test@jov.ie',
    'Browse-Admin+Clerk_Test@JOV.IE',
    'browse+clerk_test@jov.ie',
    // The made-up heavy-catalog screen-capture fixture (JOV-17993).
    'browse-heavy+clerk_test@jov.ie',
  ])('never sends mail to the synthetic canary %s', async email => {
    await expect(
      sendEmailOtp({ email, type: 'sign-in', otp: '123456' })
    ).resolves.toBeUndefined();

    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it.each(['inbound.jov.ie', 'notify.jov.ie'])(
    'tags real attempts before sending and keeps proof mail on %s out of real recovery',
    async domain => {
      vi.stubEnv('VERCEL_ENV', 'production');
      vi.stubEnv('AUTH_OTP_DELIVERY_ENABLED', 'true');
      ledger.beginOtpDelivery.mockResolvedValue('opaque-id');
      mockSendEmail.mockResolvedValue({
        success: true,
        messageId: 'provider-id',
      });
      await sendEmailOtp(input);
      await sendEmailOtp({
        ...input,
        email: 'signup+synthetic-canary-' + 'a'.repeat(20) + '@' + domain,
      });
      expect(ledger.beginOtpDelivery).toHaveBeenCalledTimes(1);
      expect(
        mockSendEmail.mock.calls.map(([options]) => options.otpRequestId)
      ).toEqual(['opaque-id', undefined]);
      expect(ledger.beginOtpDelivery.mock.invocationCallOrder[0]).toBeLessThan(
        mockSendEmail.mock.invocationCallOrder[0]
      );
    }
  );

  it('sends the code and logs a redacted sent outcome', async () => {
    mockSendEmail.mockResolvedValueOnce({ success: true, messageId: 'msg_1' });

    await expect(sendEmailOtp(input)).resolves.toBeUndefined();

    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'artist@jovie.test', text: 'code 123456' })
    );
    expect(loggedOutcomes(infoSpy)).toEqual([
      {
        outcome: 'sent',
        type: 'sign-in',
        messageId: 'msg_1',
      },
    ]);
  });

  it('rejects when the provider reports a non-sent result instead of resolving silently', async () => {
    // sendEmail returns { success: false } for Resend errors and skips; the
    // hook used to ignore it, so the API answered 200 with no email sent.
    mockSendEmail.mockResolvedValueOnce({
      success: false,
      error: 'Recipient domain example.com is reserved for testing',
    });

    await expect(sendEmailOtp(input)).rejects.toThrow(/was not sent/);

    expect(loggedOutcomes(infoSpy)).toEqual([
      expect.objectContaining({ outcome: 'failed', type: 'sign-in' }),
    ]);
    expect(mockCaptureError).toHaveBeenCalledWith(
      'Email OTP send failed',
      expect.any(Error),
      expect.objectContaining({ operation: 'sendVerificationOTP' })
    );
  });

  it.each([true, undefined])(
    'says whether a failed code may still arrive (%s)',
    async mayHaveSent => {
      mockSendEmail.mockResolvedValueOnce({ success: false, mayHaveSent });
      await expect(sendEmailOtp(input)).rejects.toMatchObject({
        name: 'OtpSendError',
        mayHaveSent: mayHaveSent === true,
      });
    }
  );

  it('rejects and logs when the provider throws', async () => {
    mockSendEmail.mockRejectedValueOnce(new Error(input.email + input.otp));

    await expect(sendEmailOtp(input)).rejects.toThrow('Email OTP was not sent');
    expect(
      JSON.stringify([
        infoSpy.mock.calls,
        mockCaptureError.mock.calls,
      ]).includes(input.otp)
    ).toBe(false);
    expect(loggedOutcomes(infoSpy)).toEqual([
      expect.objectContaining({ outcome: 'failed' }),
    ]);
  });

  it('skips the provider for deterministic test emails and still logs the outcome', async () => {
    mockIsDeterministic.mockReturnValue(true);

    await sendEmailOtp(input);

    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(loggedOutcomes(infoSpy)).toEqual([
      expect.objectContaining({ outcome: 'skipped_test_email' }),
    ]);
  });

  it('never logs the OTP or the mailbox local part', async () => {
    mockSendEmail.mockResolvedValueOnce({ success: true, messageId: 'm' });

    await sendEmailOtp(input);

    const lines = infoSpy.mock.calls
      .map(([line]: unknown[]) => String(line))
      .join('\n');
    expect(lines).not.toContain('123456');
    expect(lines).not.toContain('artist@');
  });
});
