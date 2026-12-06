const DOCUMENT_MENTION_RELEASE = 'Night Drive';
const DOCUMENT_MENTION_DSP = 'Spotify';

export async function prepareLibraryDocumentMentions(page, timeout) {
  const fixture = page.getByTestId('library-document-mentions-render-fixture');
  await fixture.waitFor({ timeout });
  // The mobile right drawer portals to the body.
  const editor = page.getByLabel('Document Content', { exact: true });
  await editor
    .getByRole('button', { name: DOCUMENT_MENTION_RELEASE, exact: true })
    .waitFor({ timeout });
  await editor
    .getByRole('button', { name: DOCUMENT_MENTION_DSP, exact: true })
    .locator('[data-dsp-icon="spotify"]')
    .waitFor({ timeout });

  await editor.press('Control+End');
  await page.keyboard.type(' @spot');
  const picker = page.getByRole('listbox', { name: 'Mention an entity' });
  await picker.getByRole('option', { name: /Spotify/ }).waitFor({ timeout });
  return {
    state: 'library-document-mentions',
    release: DOCUMENT_MENTION_RELEASE,
    dsp: DOCUMENT_MENTION_DSP,
    presentationOnly: true,
  };
}

export function hasLibraryDocumentMentions(observed) {
  return (
    observed?.state === 'library-document-mentions' &&
    observed.release === DOCUMENT_MENTION_RELEASE &&
    observed.dsp === DOCUMENT_MENTION_DSP &&
    observed.presentationOnly === true
  );
}
