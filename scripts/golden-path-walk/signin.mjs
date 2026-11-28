// Returning canary sign-in by email code, shared by the returning flows.
export default async function signInReturningCanary({
  page,
  snap,
  settle,
  otp,
  email,
  ORIGIN,
}) {
  await page.goto(`${ORIGIN}/signin`, { waitUntil: 'domcontentloaded' });
  await settle(2500);
  await snap('signin');
  const reject = page.getByRole('button', { name: /reject all/i });
  if (await reject.isVisible().catch(() => false)) {
    await reject.click();
    await settle(600);
  }
  const field = page.getByRole('textbox', { name: /^email/i }).first();
  await field.click();
  await field.pressSequentially(email, { delay: 25 });
  const started = Date.now();
  await page
    .getByRole('button', { name: /send sign-in code/i })
    .first()
    .click();
  const code = await otp(started);
  await settle(1200);
  await snap('signin otp step');
  await page
    .getByLabel(/one-time password/i)
    .first()
    .focus()
    .catch(() => {});
  await page.keyboard.type(code, { delay: 90 });
  await page
    .waitForURL(u => !u.pathname.startsWith('/signin'), { timeout: 30000 })
    .catch(() => {});
  await settle(2500);
  await snap('after signin landing');
}
