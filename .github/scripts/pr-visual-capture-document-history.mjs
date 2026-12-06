const visible = locator => locator.filter({ visible: true }).first();

export async function prepareDocumentHistory(page, timeout) {
  const fixture = visible(
    page.getByTestId('library-document-history-render-fixture')
  );
  await fixture.waitFor({ timeout });
  await page.route(
    '**/api/library/documents/11111111-1111-4111-8111-111111111111/history',
    request => {
      if (request.request().method() !== 'GET') return request.abort();
      return request.fulfill({
        json: {
          revisions: [
            {
              revision: 2,
              title: 'Release announcement',
              authorKind: 'jovie',
              createdAt: '2026-11-30T14:00:00.000Z',
            },
            {
              revision: 1,
              title: 'Single announcement draft',
              authorKind: 'creator',
              createdAt: '2026-11-29T14:00:00.000Z',
            },
          ],
          nextBefore: null,
        },
      });
    }
  );
  await visible(page.getByRole('button', { name: 'More actions' })).click({
    timeout,
  });
  await visible(page.getByRole('menuitem', { name: 'Version History' })).click({
    timeout,
  });
  const history = visible(
    page.getByRole('region', { name: 'Version History' })
  );
  await history.getByText(/R2 · Jovie/).waitFor({ timeout });
  await history.getByText(/R1 · Creator/).waitFor({ timeout });
  await history
    .getByRole('button', { name: 'Restore version 1' })
    .click({ trial: true, timeout });
  return { state: 'library-document-history', presentationOnly: true };
}
