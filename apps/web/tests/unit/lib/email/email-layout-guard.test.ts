import { assertTemplateLinks } from './assert-template-links';
/**
 * Guard for JOV-17955: every email builder renders through the one shared
 * layout and writes no colours or chrome of its own. lib/email/theme.ts picks
 * every colour from the canonical design tokens.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BASE_URL } from '@/constants/domains';
import { FOUNDER_DEMO_PERSONA } from '@/lib/demo-personas';
import { DESIGN_TOKENS } from '@/lib/design/generated/design-tokens';
import {
  getAuthOtpHtml,
  getAuthOtpSubject,
  getAuthOtpText,
} from '@/lib/email/templates/auth-otp';
import {
  type Notice,
  renderNotice,
} from '@/lib/email/templates/billing-identity';
import { getChangelogVerifyEmail } from '@/lib/email/templates/changelog-verify';
import { getClaimInviteEmail } from '@/lib/email/templates/claim-invite';
import { getFollowUpEmail } from '@/lib/email/templates/claim-invite-followup';
import { getDspBioUpdateEmail } from '@/lib/email/templates/dsp-bio-update';
import {
  getFanSubscriptionConfirmedEmail,
  getFanSubscriptionVerifyEmail,
} from '@/lib/email/templates/fan-subscription';
import { getFounderWelcomeEmail } from '@/lib/email/templates/founder-welcome';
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
import { getSubscriptionReceipt } from '@/lib/email/templates/subscription-receipt';
import { getTipThankYouEmail } from '@/lib/email/templates/tip-thank-you';
import { getVerificationApprovedEmail } from '@/lib/email/templates/verification-approved';
import { EMAIL_THEME } from '@/lib/email/theme';
import {
  buildWaitlistConfirmationEmail,
  buildWaitlistInviteEmail,
} from '@/lib/waitlist/invite';
import { buildWinbackEmail } from '@/lib/waitlist/winback';

/** Every customer-facing email builder, built with the demo artist. */
interface BuiltEmail {
  subject: string;
  text: string;
  html: string;
}

interface EmailBuilderCase {
  /** Stable id, also the preview file name */
  id: string;
  /** Source file that builds the email, relative to apps/web */
  file: string;
  /** Fan emails come from the artist */
  fromArtist: boolean;
  build: () => BuiltEmail;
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
};

const fromMessage = (result: {
  message: { subject: string; text?: string; html?: string };
}): BuiltEmail => ({
  subject: result.message.subject,
  text: result.message.text ?? '',
  html: result.message.html ?? '',
});

const sampleDate = new Date('2031-01-26T12:00:00Z');
const previews: Notice[] = [
  { purpose: 'failed', amount: '$12.34', publicPage: true },
  { purpose: 'ended', amount: '$12.34' },
  { purpose: 'cancelled', end: sampleDate },
  {
    purpose: 'subscription_refund',
    amount: '$12.34',
    date: sampleDate,
    charged: sampleDate,
    receipt: 'NV-0001',
    card: 'Visa ending 4242',
    ended: true,
  },
  { purpose: 'yearly', amount: '$12', interval: 'month', renewal: sampleDate },
  { purpose: 'public-unchecked', url: profileUrl, cover: asset('/demo.jpg') },
  { purpose: 'public', url: profileUrl, cover: asset('/demo.jpg') },
  { purpose: 'more', url: asset('/claim/status'), code: 'AB7K42' },
  { purpose: 'turned-down', artist: artistName, refunded: '$12.34' },
];

const EMAIL_BUILDER_CASES: readonly EmailBuilderCase[] = [
  ...previews.map(data => ({
    id: data.purpose,
    file: 'lib/email/templates/billing-identity.ts',
    fromArtist: false,
    build: () => renderNotice(data, artistName),
  })),
  {
    id: 'auth-otp',
    file: 'lib/email/templates/auth-otp.ts',
    fromArtist: false,
    build: () => ({
      subject: getAuthOtpSubject(),
      text: getAuthOtpText({ otpCode: '428193' }),
      html: getAuthOtpHtml({ otpCode: '428193' }),
    }),
  },
  {
    id: 'changelog-verify',
    file: 'lib/email/templates/changelog-verify.ts',
    fromArtist: false,
    build: () => getChangelogVerifyEmail({ verificationToken: 'demo-token' }),
  },
  {
    id: 'claim-invite',
    file: 'lib/email/templates/claim-invite.ts',
    fromArtist: false,
    build: () =>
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
    build: () =>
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
    build: () =>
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
    build: () => getFounderWelcomeEmail({ firstName: 'Tim' }),
  },
  {
    id: 'subscription-receipt',
    file: 'lib/email/templates/subscription-receipt.ts',
    fromArtist: false,
    build: () =>
      getSubscriptionReceipt({
        first: true,
        product: 'Demo',
        amount: 1000,
        currency: 'usd',
      }),
  },
  {
    id: 'payment-failed',
    file: 'lib/email/templates/payment-failed.ts',
    fromArtist: false,
    build: () => ({
      subject: getPaymentFailedSubject(paymentFailed),
      text: getPaymentFailedText(paymentFailed),
      html: getPaymentFailedHtml(paymentFailed),
    }),
  },
  {
    id: 'payment-recovered',
    file: 'lib/email/templates/payment-recovered.ts',
    fromArtist: false,
    build: () => {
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
    build: () => {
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
    build: () => {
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
    build: () =>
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
    build: () =>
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
    build: () => getFanSubscriptionConfirmedEmail({ artistName, profileUrl }),
  },
  {
    id: 'fan-subscription-verify',
    file: 'lib/email/templates/fan-subscription.ts',
    fromArtist: true,
    build: () =>
      getFanSubscriptionVerifyEmail({
        artistName,
        confirmUrl: profileUrl + '#confirm-updates=fixture',
      }),
  },
  {
    id: 'verification-approved',
    file: 'lib/email/templates/verification-approved.ts',
    fromArtist: false,
    build: () => getVerificationApprovedEmail({ greetingName: 'Tim' }),
  },
  {
    id: 'waitlist-winback',
    file: 'lib/waitlist/winback.ts',
    fromArtist: false,
    build: () =>
      fromMessage(
        buildWinbackEmail({
          email: 'artist@example.com',
          fullName: artistName,
          wants: ['plan a release'],
          capabilityLabel: 'release planning',
          handle: artist.handle,
          resumeUrl: asset('/start?resume=demo-token'),
          dedupKey: 'demo-waitlist-winback',
        })
      ),
  },
  {
    id: 'waitlist-invite',
    file: 'lib/waitlist/invite.ts',
    fromArtist: false,
    build: () =>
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
    build: () =>
      fromMessage(
        buildWaitlistConfirmationEmail({
          email: 'artist@example.com',
          fullName: artistName,
          dedupKey: 'demo-waitlist-confirmation',
        })
      ),
  },
];

const WEB_ROOT = join(__dirname, '../../../..');
const TEMPLATES_DIR = 'lib/email/templates';
const EXTRA_BUILDER_FILES = [
  'lib/waitlist/invite.ts',
  'lib/waitlist/winback.ts',
];
const HELPER_ONLY_FILES = new Set([`${TEMPLATES_DIR}/personalization.ts`]);

const HEX_COLOUR = /#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?(?:[0-9a-fA-F]{2})?\b/g;
const HAND_WRITTEN_CHROME = /style=|<table|<body|<!DOCTYPE|bgcolor/gi;
const LAYOUT_IMPORT = /from '(?:\.\.\/layout|@\/lib\/email\/layout)'/;

/** Builder files with hand-written HTML or colours. JOV-17955 took it to zero. */
const KNOWN_VIOLATIONS: readonly string[] = [];

function builderFiles(): string[] {
  const templates = readdirSync(join(WEB_ROOT, TEMPLATES_DIR))
    .filter(name => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map(name => `${TEMPLATES_DIR}/${name}`)
    .filter(file => !HELPER_ONLY_FILES.has(file));
  return [...templates, ...EXTRA_BUILDER_FILES].sort();
}

function violationsFor(file: string): string[] {
  const source = readFileSync(join(WEB_ROOT, file), 'utf8');
  const problems: string[] = [];
  for (const match of source.match(HEX_COLOUR) ?? []) {
    problems.push(`${file}: hex colour ${match}`);
  }
  for (const match of source.match(HAND_WRITTEN_CHROME) ?? []) {
    problems.push(`${file}: hand-written markup ${match}`);
  }
  if (!LAYOUT_IMPORT.test(source)) {
    problems.push(`${file}: does not import the shared email layout`);
  }
  return problems;
}

describe('email layout guard (JOV-17955)', () => {
  it('has no builder writing its own colours or chrome', () => {
    const violations = builderFiles().flatMap(violationsFor);
    expect(violations).toEqual(KNOWN_VIOLATIONS);
  });

  it('keeps every builder file in the built case list', () => {
    const covered = new Set(EMAIL_BUILDER_CASES.map(c => c.file));
    const missing = builderFiles().filter(file => !covered.has(file));
    expect(missing).toEqual([]);
    expect(EMAIL_BUILDER_CASES).toHaveLength(28);
  });

  it('takes every colour from the canonical design tokens', () => {
    for (const file of ['lib/email/layout.ts', 'lib/email/theme.ts']) {
      const source = readFileSync(join(WEB_ROOT, file), 'utf8');
      expect(source.match(HEX_COLOUR) ?? []).toEqual([]);
    }
    expect(EMAIL_THEME.light.text).toBe(DESIGN_TOKENS.brand.ink);
    expect(EMAIL_THEME.light.buttonBackground).toBe(DESIGN_TOKENS.brand.ink);
    expect(EMAIL_THEME.light.secondary).toBe('#6f6f6f');
    expect(EMAIL_THEME.dark.background).toBe(DESIGN_TOKENS.brand.ink);
    expect(EMAIL_THEME.dark.buttonBackground).toBe('white');
  });

  describe.each(EMAIL_BUILDER_CASES)('$id', emailCase => {
    const email = emailCase.build();

    it('renders through the shared layout', () => {
      expect(email.html).toContain('class="jv-container"');
      expect(email.html).toContain('name="color-scheme" content="light dark"');
    });

    it('has at most one button', () => {
      const buttons = email.html.match(/class="jv-button"/g) ?? [];
      expect(buttons.length).toBeLessThanOrEqual(1);
    });

    it('has a plain-text version and a subject', () => {
      expect(email.subject.trim()).not.toBe('');
      expect(email.text.trim()).not.toBe('');
      expect(email.text).not.toMatch(/<[a-z][^>]*>/i);
    });

    it('signs fan email from the artist with one Powered by Jovie line', () => {
      const poweredBy = email.html.match(/Powered by Jovie/g) ?? [];
      expect(poweredBy).toHaveLength(emailCase.fromArtist ? 1 : 0);
    });
  });

  it('escapes a hostile name in the winback email', () => {
    const { message } = buildWinbackEmail({
      email: 'artist@example.com',
      fullName: '<img src=x>',
      wants: ['plan a release'],
      capabilityLabel: 'release planning',
      handle: 'demo',
      resumeUrl: 'https://jov.ie/start?a=1&b=2',
      dedupKey: 'demo',
    });
    expect(message.html).toContain('Hi &lt;img src=x&gt;,');
    expect(message.html).toContain('href="https://jov.ie/start?a=1&amp;b=2"');
  });

  it('never ships the old indigo button colour', () => {
    for (const emailCase of EMAIL_BUILDER_CASES) {
      expect(emailCase.build().html.toLowerCase()).not.toContain('#4f46e5');
    }
  });

  it('resolves case files relative to apps/web', () => {
    for (const emailCase of EMAIL_BUILDER_CASES) {
      expect(relative(WEB_ROOT, join(WEB_ROOT, emailCase.file))).toBe(
        emailCase.file
      );
    }
  });
});

it.each(EMAIL_BUILDER_CASES)('$id links resolve to app routes', entry =>
  assertTemplateLinks(entry.build())
);
it('points failed renewals to billing and only promises visibility for public pages', () => {
  for (const publicPage of [true, false]) {
    const email = renderNotice({
      purpose: 'failed',
      amount: '$12.34',
      publicPage,
    });
    for (const body of [email.text, email.html]) {
      expect(body).toContain('Pro is off until it goes through.');
      expect(body.includes('Your page stays online either way.')).toBe(
        publicPage
      );
      expect(body).toContain('/app/settings/billing');
    }
  }
});
it('failed payment describes the immediate pause and working billing destination', () => {
  for (const attemptCount of [1, 2, 3]) {
    const data = { ...paymentFailed, attemptCount };
    for (const body of [
      getPaymentFailedText(data),
      getPaymentFailedHtml(data),
    ]) {
      expect(body).toContain('Pro is paused until your payment goes through.');
      expect(body).toContain('Your page stays online.');
      expect(body).not.toMatch(/days|expires soon/i);
      expect(body).toContain('/app/settings/billing');
    }
  }
});
