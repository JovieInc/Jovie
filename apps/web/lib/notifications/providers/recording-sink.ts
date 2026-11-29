import type {
  EmailMessage,
  EmailProvider,
  NotificationChannelResult,
} from '@/types/notifications';

/**
 * Test sink for the email provider seam (`setEmailProvider`). Records each
 * fully rendered message instead of handing it to the send gateway, so a test
 * can prove that a fan email was queued, rendered and dispatched without any
 * real delivery. Never install it in production code paths.
 */
export class RecordingEmailProvider implements EmailProvider {
  provider: EmailProvider['provider'] = 'debug';
  readonly messages: EmailMessage[] = [];

  async sendEmail(message: EmailMessage): Promise<NotificationChannelResult> {
    this.messages.push(message);
    return {
      channel: 'email',
      status: 'sent',
      provider: this.provider,
      detail: `sink-${this.messages.length}`,
    };
  }
}
