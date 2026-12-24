import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BASE_URL } from '@/constants/app';
import {
  notifyVerificationRequest,
  sendVerificationApprovedEmail,
} from '@/lib/verification/notifications';

const mockSendSlackMessage = vi.hoisted(() => vi.fn());
const mockSendEmail = vi.hoisted(() => vi.fn());

vi.mock('@/lib/notifications/providers/slack', () => ({
  sendSlackMessage: mockSendSlackMessage,
}));

vi.mock('@/lib/email/send', () => ({
  sendEmail: mockSendEmail,
}));

/** Visible body copy, one line per block, so approved wording is pinned exactly. */
function visibleCopy(html: string): string[] {
  return html
    .slice(html.indexOf('<body'))
    .replace(/<!--\[if mso\]>[\s\S]*?<!\[endif\]-->/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .split(/<[^>]+>/)
    .map(line => line.trim())
    .filter(Boolean);
}

describe('verification notifications', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendSlackMessage.mockResolvedValue({ status: 'sent' });
    mockSendEmail.mockResolvedValue({ success: true, messageId: 'msg_123' });
  });

  it('sends a Slack notification for verification requests', async () => {
    const result = await notifyVerificationRequest({
      name: 'Alex Artist',
      email: 'alex@example.com',
      username: 'alex',
      profileId: 'profile_1',
    });

    expect(mockSendSlackMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'Alex Artist requested profile verification',
      })
    );

    const slackPayload = mockSendSlackMessage.mock.calls[0][0] as {
      blocks?: Array<{ text?: { text: string } }>;
    };

    expect(slackPayload.blocks?.[0]?.text?.text).toContain(
      `<${BASE_URL}/alex|Open profile>`
    );
    expect(result).toEqual({ status: 'sent' });
  });

  it('sends exact Tim-style email after verification is approved', async () => {
    await sendVerificationApprovedEmail({
      to: 'pro@example.com',
      firstName: 'Sam',
    });

    const expectedText =
      'Sam,\n\n' +
      'Hey, just saw you requested verification - pushed it through for you. Really excited to have you on the product. Let me know if you have any questions or feedback.\n\n' +
      '- Tim';

    // Founder stream: the gateway sets Tim's sender and reply-to from the registry.
    expect(mockSendEmail).toHaveBeenCalledWith({
      stream: 'founder',
      purpose: 'verification-decision',
      consent: 'existing-relationship',
      to: 'pro@example.com',
      subject: 'Quick update from Tim',
      text: expectedText,
      html: expect.any(String),
    });
    const { html } = mockSendEmail.mock.calls[0][0] as { html: string };
    expect(visibleCopy(html)).toEqual([
      'Sam,',
      'Hey, just saw you requested verification - pushed it through for you. Really excited to have you on the product. Let me know if you have any questions or feedback.',
      '- Tim',
    ]);
    expect(html).toContain('<title>Quick update from Tim</title>');
  });

  it('uses a generic verification approval greeting for non-name input', async () => {
    await sendVerificationApprovedEmail({
      to: 'pro@example.com',
      firstName: '@bad_handle',
    });

    const emailPayload = mockSendEmail.mock.calls[0][0] as {
      html: string;
      text: string;
    };

    expect(emailPayload.text).toMatch(/^Hey there,\n\n/);
    expect(emailPayload.html).toContain('>Hey there,</p>');
    expect(emailPayload.text).not.toContain('@bad_handle');
    expect(emailPayload.html).not.toContain('@bad_handle');
  });
});
