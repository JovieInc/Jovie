/**
 * Every customer-facing email builder, rendered with the demo artist
 * (JOV-17955). Shared by the layout guard and the preview renderer.
 */

import { BASE_URL } from '@/constants/domains';
import { FOUNDER_DEMO_PERSONA } from '@/lib/demo-personas';
import {
  getAuthOtpHtml,
  getAuthOtpSubject,
  getAuthOtpText,
} from '@/lib/email/templates/auth-otp';
import { getChangelogVerifyEmail } from '@/lib/email/templates/changelog-verify';
import { getClaimInviteEmail } from '@/lib/email/templates/claim-invite';
import { getFollowUpEmail } from '@/lib/email/templates/claim-invite-followup';
import { getDspBioUpdateEmail } from '@/lib/email/templates/dsp-bio-update';
import {
  getFanSubscriptionConfirmedEmail,
  getFanSubscriptionVerifyEmail,
} from '@/lib/email/templates/fan-subscription';
import { getFounderWelcomeEmail } from '@/lib/email/templates/founder-welcome';
import { getPaidWelcomeEmail } from '@/lib/email/templates/paid-welcome';
import {
  getPaymentFailedHtml,
  getPaymentFailedSubject,
  getPaymentFailedText,
  type PaymentFailedTemplateData,
} from '@/lib/email/templates/payment-failed';
import {
  getPaymentRecoveredHtml,
  getPaymentRecoveredSubject,
  getPaymentRecoveredText,
} from '@/lib/email/templates/payment-recovered';
import {
  getPromoDownloadOtpHtml,
  getPromoDownloadOtpSubject,
  getPromoDownloadOtpText,
} from '@/lib/email/templates/promo-download-otp';
import {
  getPromoDownloadThankYouHtml,
  getPromoDownloadThankYouSubject,
  getPromoDownloadThankYouText,
} from '@/lib/email/templates/promo-download-thank-you';
import { getReleaseDayNotificationEmail } from '@/lib/email/templates/release-day-notification';
import { getTipThankYouEmail } from '@/lib/email/templates/tip-thank-you';
import { getVerificationApprovedEmail } from '@/lib/email/templates/verification-approved';
import {
  buildWaitlistConfirmationEmail,
  buildWaitlistInviteEmail,
} from '@/lib/waitlist/invite';

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

export interface EmailBuilderCase {
  /** Stable id, also the preview file name */
  id: string;
  /** Source file that builds the email, relative to apps/web */
  file: string;
  /** Fan emails come from the artist */
  fromArtist: boolean;
  render: () => RenderedEmail;
}

const artist = FOUNDER_DEMO_PERSONA.profile;
const release = FOUNDER_DEMO_PERSONA.releases[0];
const asset = (path: string) => `${BASE_URL.replace(/\/$/, '')}${path}`;
const artistName = artist.displayName;
const profileUrl = asset(`/${artist.handle}`);
const fanEmail = 'fan@example.com';

const paymentFailed: PaymentFailedTemplateData = {
  userName: artistName,
  amountDue: 3900,
  currency: 'usd',
  attemptCount: 3,
  planName: 'Pro',
  invoiceId: 'in_demo',
  daysRemaining: 3,
};

const fromMessage = (result: {
  message: { subject: string; text?: string; html?: string };
}): RenderedEmail => ({
  subject: result.message.subject,
  text: result.message.text ?? '',
  html: result.message.html ?? '',
});

export const EMAIL_BUILDER_CASES: readonly EmailBuilderCase[] = [
  {
    id: 'auth-otp',
    file: 'lib/email/templates/auth-otp.ts',
    fromArtist: false,
    render: () => ({
      subject: getAuthOtpSubject(),
      text: getAuthOtpText({ otpCode: '428193' }),
      html: getAuthOtpHtml({ otpCode: '428193' }),
    }),
  },
  {
    id: 'changelog-verify',
    file: 'lib/email/templates/changelog-verify.ts',
    fromArtist: false,
    render: () => getChangelogVerifyEmail({ verificationToken: 'demo-token' }),
  },
  {
    id: 'claim-invite',
    file: 'lib/email/templates/claim-invite.ts',
    fromArtist: false,
    render: () =>
      getClaimInviteEmail({
        creatorName: artistName,
        username: artist.handle,
        claimToken: 'demo-claim-token',
        avatarUrl: asset(artist.avatarSrc),
        recipientEmail: 'artist@example.com',
      }),
  },
  {
    id: 'claim-invite-followup',
    file: 'lib/email/templates/claim-invite-followup.ts',
    fromArtist: false,
    render: () =>
      getFollowUpEmail({
        creatorName: artistName,
        username: artist.handle,
        claimToken: 'demo-claim-token',
        recipientEmail: 'artist@example.com',
        followUpNumber: 1,
      }),
  },
  {
    id: 'dsp-bio-update',
    file: 'lib/email/templates/dsp-bio-update.ts',
    fromArtist: false,
    render: () =>
      getDspBioUpdateEmail({
        artistName,
        username: artist.handle,
        dspDisplayName: 'Apple Music',
        externalArtistUrl: artist.appleMusicUrl,
        bioText: 'Tim White is an electronic artist based in San Francisco.',
        spotifyUrl: artist.spotifyUrl,
      }),
  },
  {
    id: 'founder-welcome',
    file: 'lib/email/templates/founder-welcome.ts',
    fromArtist: false,
    render: () => getFounderWelcomeEmail({ firstName: 'Tim' }),
  },
  {
    id: 'paid-welcome',
    file: 'lib/email/templates/paid-welcome.ts',
    fromArtist: false,
    render: () => getPaidWelcomeEmail({ firstName: 'Tim', offerName: 'Pro' }),
  },
  {
    id: 'payment-failed',
    file: 'lib/email/templates/payment-failed.ts',
    fromArtist: false,
    render: () => ({
      subject: getPaymentFailedSubject(paymentFailed),
      text: getPaymentFailedText(paymentFailed),
      html: getPaymentFailedHtml(paymentFailed),
    }),
  },
  {
    id: 'payment-recovered',
    file: 'lib/email/templates/payment-recovered.ts',
    fromArtist: false,
    render: () => {
      const data = {
        userName: artistName,
        amountPaid: 3900,
        currency: 'usd',
        planName: 'Pro',
      };
      return {
        subject: getPaymentRecoveredSubject(),
        text: getPaymentRecoveredText(data),
        html: getPaymentRecoveredHtml(data),
      };
    },
  },
  {
    id: 'promo-download-otp',
    file: 'lib/email/templates/promo-download-otp.ts',
    fromArtist: true,
    render: () => {
      const data = {
        title: release.title,
        artistName,
        otpCode: '428193',
        artworkUrl: asset(release.artworkUrl),
      };
      return {
        subject: getPromoDownloadOtpSubject(data),
        text: getPromoDownloadOtpText(data),
        html: getPromoDownloadOtpHtml(data),
      };
    },
  },
  {
    id: 'promo-download-thank-you',
    file: 'lib/email/templates/promo-download-thank-you.ts',
    fromArtist: true,
    render: () => {
      const data = {
        releaseTitle: release.title,
        artistName,
        artistHandle: artist.handle,
        artworkUrl: asset(release.artworkUrl),
        files: [
          {
            title: `${release.title} (Extended Mix)`,
            downloadUrl: 'https://downloads.example.com/extended.wav',
            fileMimeType: 'audio/wav',
            fileSizeBytes: 62_914_560,
          },
          {
            title: `${release.title} (Radio Edit)`,
            downloadUrl: 'https://downloads.example.com/radio.mp3',
            fileMimeType: 'audio/mpeg',
            fileSizeBytes: 8_388_608,
          },
        ],
      };
      return {
        subject: getPromoDownloadThankYouSubject(data),
        text: getPromoDownloadThankYouText(data),
        html: getPromoDownloadThankYouHtml(data),
      };
    },
  },
  {
    id: 'release-day-notification',
    file: 'lib/email/templates/release-day-notification.ts',
    fromArtist: true,
    render: () =>
      getReleaseDayNotificationEmail({
        artistName,
        releaseTitle: release.title,
        artworkUrl: asset(release.artworkUrl),
        username: artist.handle,
        slug: release.slug,
        streamingLinks: Object.entries(release.providerUrls).map(
          ([providerId, url]) => ({ providerId, url: url ?? '' })
        ),
        subscriberName: 'Sam',
      }),
  },
  {
    id: 'tip-thank-you',
    file: 'lib/email/templates/tip-thank-you.ts',
    fromArtist: true,
    render: () =>
      getTipThankYouEmail({
        fanName: 'Sam',
        artistName,
        profileHandle: artist.handle,
        artistPhoto: asset(artist.avatarSrc),
        amountCents: 1000,
        musicLinks: {
          spotify: artist.spotifyUrl,
          appleMusic: artist.appleMusicUrl,
          youtube: artist.youtubeUrl,
        },
        socialLinks: [
          { platform: 'Instagram', url: 'https://instagram.com/timwhite' },
        ],
        unsubscribeToken: 'demo-unsubscribe-token',
        profileId: 'demo-profile',
        recipientEmail: fanEmail,
      }),
  },
  {
    id: 'fan-subscription-confirmed',
    file: 'lib/email/templates/fan-subscription.ts',
    fromArtist: true,
    render: () => getFanSubscriptionConfirmedEmail({ artistName, profileUrl }),
  },
  {
    id: 'fan-subscription-verify',
    file: 'lib/email/templates/fan-subscription.ts',
    fromArtist: true,
    render: () =>
      getFanSubscriptionVerifyEmail({ artistName, otpCode: '428193' }),
  },
  {
    id: 'verification-approved',
    file: 'lib/email/templates/verification-approved.ts',
    fromArtist: false,
    render: () => getVerificationApprovedEmail({ greetingName: 'Tim' }),
  },
  {
    id: 'waitlist-invite',
    file: 'lib/waitlist/invite.ts',
    fromArtist: false,
    render: () =>
      fromMessage(
        buildWaitlistInviteEmail({
          email: 'artist@example.com',
          fullName: artistName,
          dedupKey: 'demo-waitlist-invite',
          token: 'demo-invite-token',
        })
      ),
  },
  {
    id: 'waitlist-confirmation',
    file: 'lib/waitlist/invite.ts',
    fromArtist: false,
    render: () =>
      fromMessage(
        buildWaitlistConfirmationEmail({
          email: 'artist@example.com',
          fullName: artistName,
          dedupKey: 'demo-waitlist-confirmation',
        })
      ),
  },
];
