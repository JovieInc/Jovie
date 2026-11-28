import signInReturningCanary from './signin.mjs';

// Returning creator canary: sign in -> dashboard -> public profile -> first valuable action (chat) -> upgrade
export default async function flowReturning({
  page,
  snap,
  settle,
  otp,
  email,
  ORIGIN,
}) {
  await signInReturningCanary({ page, snap, settle, otp, email, ORIGIN });
  await settle(6000);
  await snap('dashboard settled');
  const handle = process.env.PROFILE_HANDLE ?? 'gooddropouts';
  await page.goto(`${ORIGIN}/${handle}`, { waitUntil: 'domcontentloaded' });
  await settle(3500);
  await snap('public profile');
  await page.goto(`${ORIGIN}/app/chat`, { waitUntil: 'domcontentloaded' });
  await settle(4000);
  await snap('chat home');
  const input = page
    .locator('textarea, [aria-label="Chat message input" i]')
    .first();
  await input.click();
  await input.pressSequentially(
    'What should I do this week to get more listeners?',
    { delay: 20 }
  );
  await input.press('Enter');
  await settle(5000);
  await snap('first action sent');
  await settle(20000);
  await snap('first action answered');
  await page.goto(`${ORIGIN}/app/settings/billing`, {
    waitUntil: 'domcontentloaded',
  });
  await settle(4000);
  await snap('billing upgrade');
  await page.goto(`${ORIGIN}/pricing`, { waitUntil: 'domcontentloaded' });
  await settle(3000);
  await snap('pricing');
}
