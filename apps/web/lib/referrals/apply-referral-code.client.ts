/** Client POST for /api/referrals/apply (used from ReferralStartApply mutation). */
export async function applyReferralCode(code: string): Promise<void> {
  const response = await fetch('/api/referrals/apply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  if (!response.ok) {
    throw new Error('referral apply failed');
  }
}
