import { BASE_URL } from '@/constants/domains';
import { APP_ROUTES } from '@/constants/routes';
import { claims, requireClaim } from '@/lib/billing/offer/claims';
import { OFFER } from '@/lib/billing/offer/offer';
import { escapeHtml } from '@/lib/email/utils';

export type TrialReminderDay = (typeof OFFER.trial.reminderDays)[number];

export function getTrialReminderEmail(
  day: TrialReminderDay,
  footer: { unsubscribeUrl: string; postalAddress: string }
) {
  const pro = OFFER.plans.pro.displayName;
  const finalDay = day === OFFER.trial.days - 1;
  const subject = requireClaim(
    finalDay ? 'trial.final_reminder_subject' : 'trial.reminder_subject'
  );
  const body = claims([
    finalDay ? 'trial.final_reminder_timing' : 'trial.reminder_timing',
    'trial.ends_to_free',
    'trial.never_charged_automatically',
  ]);
  const upgradeUrl = `${BASE_URL}${APP_ROUTES.SETTINGS_BILLING}`;
  const cta = `Review ${pro}`;
  const text = `${body}\n\n${cta}: ${upgradeUrl}\n\n${footer.postalAddress}\nUnsubscribe: ${footer.unsubscribeUrl}`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="font-family:system-ui,sans-serif;max-width:560px;margin:32px auto;padding:0 20px;line-height:1.6">
  <h1 style="font-size:24px">Jovie</h1>
  <p>${escapeHtml(body)}</p>
  <p><a href="${escapeHtml(upgradeUrl)}">${escapeHtml(cta)}</a></p>
  <p style="font-size:13px">${escapeHtml(footer.postalAddress)}<br>
  <a href="${escapeHtml(footer.unsubscribeUrl)}">Unsubscribe</a></p>
</body></html>`;
  return { subject, text, html };
}
