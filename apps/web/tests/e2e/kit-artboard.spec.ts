import { expect, test } from '@playwright/test';

/**
 * Kit artboard in Work (JOV-17677): a new kit opens as a view of the Work
 * route with an empty board at revision 1, and a missing kit is a 404.
 * Needs a signed-in creator and a database with migration 0205.
 */

test.use({ storageState: { cookies: [], origins: [] } });

test.describe('kit artboard', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(
      '/api/dev/test-auth/enter?persona=creator-ready&redirect=/app/library'
    );
    await expect(page).toHaveURL(/\/app\/library/);
  });

  test('opens a new kit as an empty artboard inside Work', async ({ page }) => {
    const created = await page.request.post('/api/kits', {
      data: { name: 'E2E retargeting kit' },
    });
    expect(created.status()).toBe(201);
    const { id } = (await created.json()) as { id: string };

    await page.goto(`/app/library?kit=${id}`);
    const board = page.getByTestId('kit-artboard');
    await expect(
      board.getByRole('heading', { name: 'E2E retargeting kit' })
    ).toBeVisible();
    await expect(board.getByText(/No shots yet/)).toBeVisible();
    await expect(board.getByRole('link', { name: 'Work' })).toBeVisible();

    const opened = await page.request.get(`/api/kits/artboard?kitId=${id}`);
    expect(opened.status()).toBe(200);
    const body = (await opened.json()) as {
      board: { head: { revision: number } };
    };
    expect(body.board.head.revision).toBe(1);

    const stale = await page.request.post('/api/kits/artboard', {
      data: {
        kitId: id,
        edit: {
          expectedRevision: 7,
          operation: { type: 'restore', revision: 1 },
        },
      },
    });
    expect(stale.status()).toBe(409);
  });

  test('a kit that is not yours is not found', async ({ page }) => {
    const response = await page.goto(
      '/app/library?kit=00000000-0000-4000-8000-000000000000'
    );
    expect(response?.status()).toBe(404);
  });
});
