// From apps/web: pnpm exec tsx --conditions=react-server scripts/preview-lifecycle.ts
// No command-line recipients. The operator supplies the private internal list
// and the gateway's outbound review card for the sample lifecycle messages.
import { sendStreamEmail } from '@/lib/email/gateway';
import { internalInboxes, previews } from '@/lib/email/lifecycle/preview';
import { buildUnsubscribeUrl } from '@/lib/recovery/email';

async function main() {
  const card = process.env.EMAIL_PREVIEW_CARD_ID;
  if (!card || !process.env.LEGAL_MAILING_ADDRESS?.trim())
    throw new Error('Missing preview card or postal address');
  for (const to of internalInboxes(process.env.EMAIL_PREVIEW_INBOXES ?? '')) {
    const url = buildUnsubscribeUrl(to);
    if (!url) throw new Error('Unsubscribe unavailable');
    for (const sample of previews(to, new Date(), url, card)) {
      const result = await sendStreamEmail({
        ...sample,
        stream: sample.stream,
        purpose: 'internal-preview',
      });
      if (result.status !== 'sent')
        throw new Error('Preview blocked: ' + result.status);
    }
  }
}
main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
