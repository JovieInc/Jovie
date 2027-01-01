# Founder text policy

Unprompted iMessage to Tim is an allowlist. Everything else lands on the
dashboard and Ovie.

## Texts Tim

- Production down
- Payments (paid, cancelled, payment failed, dispute, refund requested, refunded)
- Leaked secrets and critical security
- Spend: Vercel **75%** and **100%** budget alerts
- Morning brief
- Projection slips or sudden metric drops the factory is not already fixing
- Urgent customer messages (bug, billing, anger, public, legal)

Overnight grouping still texts when it holds a payment or an explicit urgent
topic. Copy is never pattern-matched.

## Does not text Tim

- Non-urgent customer messages: Ovie and the dashboard, **with a draft reply**
- Routine shipping updates and wins: dashboard and Ovie only
- Signups, stuck checkout, and the “Alerts are on” probe: push/email backup

## Code

| Surface | Gate |
| --- | --- |
| Founder billing alerts | `apps/web/lib/founder-alerts/sms-policy.ts` |
| Customer voice | `founderText` on `jovie.customer-voice/v1` (`sms` or `ovie-dashboard`) |
| Vercel spend | `scripts/lib/spend-guard.mjs` (`founderText` on the spend report) |

Photon/iMessage still runs in Summer. Jovie refuses SMS before the Summer POST
when the class is not on the allowlist, and skips the text channel so a policy
refusal is not a backup warning.
