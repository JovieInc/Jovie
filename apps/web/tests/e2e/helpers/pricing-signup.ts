import { expect, type Page } from '@playwright/test';

export async function enterProSignup(page: Page) {
  const pro = page
    .getByTestId('marketing-pricing-plan-pro')
    .getByRole('link', { name: 'Get Pro today' });
  await expect(pro).toHaveAttribute('href', '/start?plan=pro&interval=month');
  await pro.click();
  await expect(page).toHaveURL(/\/start\?plan=pro&interval=month$/);
  await expect(page.getByTestId('onboarding-chat')).toBeVisible();
}
