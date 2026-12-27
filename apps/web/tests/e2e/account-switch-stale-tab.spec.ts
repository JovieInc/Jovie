/**
 * A tab left open on one account while the browser signs in to another
 * (JOV-18240). Sign-in and sign-out go through the real email code form and the
 * real Sign Out button; the test route only creates the two accounts.
 */
import {
  type BrowserContext,
  expect,
  type Page,
  request,
  test,
} from '@playwright/test';
import { prepareBetterAuthEmailOtp } from '../helpers/better-auth-email-otp';

const TASKS = '/app/tasks';
const NOTICE = 'page-account-notice';

test.use({
  storageState: { cookies: [], origins: [] },
  viewport: { width: 1280, height: 844 },
  colorScheme: 'dark',
});
test.describe.configure({ mode: 'serial' });

let emails: { a: string; b: string };

test.beforeAll(async ({ baseURL }) => {
  const api = await request.newContext({ baseURL, ignoreHTTPSErrors: true });
  const create = async (persona: string) => {
    const response = await api.post('/api/dev/test-auth/session', {
      data: { persona },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return (await response.json()).email as string;
  };
  emails = { a: await create('creator-ready'), b: await create('admin') };
  await api.dispose();
});

async function signIn(page: Page, email: string) {
  const form = await prepareBetterAuthEmailOtp(page, {
    email,
    entryPath: '/signin',
  });
  await form.submit();
  await page.waitForURL(url => url.pathname.startsWith('/app'));
  await form.dispose();
}

async function signOut(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/settings/account');
  // A click before the page is interactive does nothing.
  await expect(async () => {
    await Promise.all([
      page.waitForRequest(/\/api\/auth\/sign-out/, { timeout: 1000 }),
      page
        .getByRole('button', { name: 'Sign Out', exact: true })
        .click({ timeout: 1000 }),
    ]);
  }).toPass({ timeout: 20_000 });
  await page.waitForURL(url => !url.pathname.startsWith('/app'));
}

async function openTasks(page: Page) {
  await page.goto(TASKS);
  await expect(
    page.getByRole('button', { name: 'New Task' }).first()
  ).toBeVisible();
}

async function typeTask(page: Page, title: string) {
  const name = page.getByLabel('New Task Name');
  await expect(async () => {
    if (!(await name.isVisible())) {
      await page
        .getByRole('button', { name: 'New Task' })
        .first()
        .click({ timeout: 1000 });
    }
    await expect(name).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  await name.fill(title);
}

async function saveTask(page: Page) {
  await page.getByRole('button', { name: 'Create', exact: true }).click();
}

/** Uses a second tab, so the first tab stays open the whole time. */
async function switchAccount(context: BrowserContext, email: string) {
  const tab = await context.newPage();
  await signOut(tab);
  await signIn(tab, email);
  return tab;
}

test('a write from the old tab is refused and explained', async ({
  context,
  page,
}) => {
  const title = `Stale tab ${Date.now()}`;
  await signIn(page, emails.a);
  await openTasks(page);
  await typeTask(page, title);
  // Without a session check, only the server can notice the switch.
  await page.route('**/api/auth/get-session**', route => route.abort());

  const other = await switchAccount(context, emails.b);
  await saveTask(page);

  const notice = page.getByTestId(NOTICE);
  await expect(notice).toContainText("your last change wasn't saved");
  await expect(
    notice.getByRole('button', { name: 'Copy Unsaved Text' })
  ).toBeVisible();
  await expect(page.getByLabel('New Task Name')).toHaveCount(0);

  await other.setViewportSize({ width: 1280, height: 844 });
  await openTasks(other);
  await expect(other.getByText(title)).toHaveCount(0);
});

test('returning to the old tab clears it and says why', async ({
  context,
  page,
}) => {
  await signIn(page, emails.a);
  await openTasks(page);
  await typeTask(page, 'Unsaved words');

  await switchAccount(context, emails.b);
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));

  const notice = page.getByTestId(NOTICE);
  await expect(notice).toContainText("You're signed in to a different account");
  await expect(page.getByLabel('New Task Name')).toHaveCount(0);

  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await notice.getByRole('button', { name: 'Copy Unsaved Text' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    'Unsaved words'
  );

  await notice
    .getByRole('button', { name: 'Continue With This Account' })
    .click();
  await page.waitForURL(url => url.pathname.startsWith('/app'));
  await expect(notice).toHaveCount(0);
});

test('the same person signing in again keeps working in the old tab', async ({
  context,
  page,
}) => {
  const title = `Same person ${Date.now()}`;
  await signIn(page, emails.a);
  await openTasks(page);

  await switchAccount(context, emails.a);
  await page.bringToFront();
  const checked = page.waitForResponse(/\/api\/auth\/get-session/);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await checked;

  await typeTask(page, title);
  await saveTask(page);
  await expect(page.getByText(title).first()).toBeVisible();
  await expect(page.getByTestId(NOTICE)).toHaveCount(0);
});
