import { verifyUnsubscribeToken } from '@/lib/email/unsubscribe-token';
import { captureError } from '@/lib/error-tracking';
import { addSuppression } from '@/lib/notifications/suppression';
import { ask, done, oldLink, retry } from './email-message';

export function suppressionPage(kind: 'claim-invites' | 'recovery') {
  const claim = kind === 'claim-invites';
  function query(request: Request) {
    return new URL(request.url).searchParams.get('token');
  }
  return {
    async GET(request: Request) {
      const token = query(request);
      if (!token || !verifyUnsubscribeToken(token)) return oldLink();
      return ask(
        claim
          ? 'Invites to claim a page on Jovie'
          : 'Reminders about finishing your page'
      );
    },
    async POST(request: Request) {
      // Claim invites have also accepted a form token. Mail clients send only
      // List-Unsubscribe=One-Click in the body and the token on the URL.
      const token =
        query(request) ??
        (claim
          ? (await request.formData().catch(() => null))?.get('token')
          : null);
      const email = typeof token === 'string' && verifyUnsubscribeToken(token);
      if (!email) return oldLink();
      try {
        const result = await addSuppression(
          email,
          'user_request',
          claim ? 'claim_invite_unsubscribe' : 'recovery_unsubscribe',
          {
            metadata: {
              notes: claim
                ? 'Unsubscribed via claim invite email link'
                : 'Unsubscribed via recovery email link',
            },
          }
        );
        if (!result.success) return retry();
        return claim
          ? done('No more invites from Jovie')
          : done('Your page is still saved', undefined, {
              label: 'Finish Your Page',
              href: '/onboarding',
            });
      } catch (error) {
        void captureError('Email suppression failed', error, { kind });
        return retry();
      }
    },
  };
}
