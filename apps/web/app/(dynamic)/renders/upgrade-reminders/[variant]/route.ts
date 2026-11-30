import { recoveryUnsubscribeConfirmation } from '@/lib/email/templates/recovery-unsubscribe';
import { getTrialReminderEmail } from '@/lib/email/templates/trial-reminder';
import {
  isRenderFixtureEnabled,
  RENDER_FIXTURE_X_ROBOTS_TAG,
} from '@/lib/render-fixture-policy';

export async function GET(
  request: Request,
  { params }: { readonly params: Promise<{ readonly variant: string }> }
) {
  if (!isRenderFixtureEnabled()) return new Response(null, { status: 404 });
  const { variant } = await params;
  const unsubscribeUrl = new URL('./unsubscribe', request.url).href;
  let html: string;
  switch (variant) {
    case 'day-10':
    case 'day-13':
      html = getTrialReminderEmail(variant === 'day-10' ? 10 : 13, {
        unsubscribeUrl,
        postalAddress: 'Jovie · Sample mailing address',
      }).html;
      break;
    case 'unsubscribe':
      html = recoveryUnsubscribeConfirmation('fixture');
      break;
    default:
      return new Response(null, { status: 404 });
  }
  return new Response(html, {
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'text/html; charset=utf-8',
      'X-Robots-Tag': RENDER_FIXTURE_X_ROBOTS_TAG,
    },
  });
}
