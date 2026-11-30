import { readFile } from 'node:fs/promises';

export const ALBUM_ART_CAPTURE_ROUTE = '/renders/surfaces/album-art';

const previewUrls =
  /^https:\/\/album-art\.example\.test\/artwork\/generated\/fixture\/capture\/candidate-([12])-preview\.jpg$/;
const coverFiles = ['first-light', 'the-deep-end'];

export async function installAlbumArtCapture(page, route) {
  if (route !== ALBUM_ART_CAPTURE_ROUTE) return;
  await page.addInitScript(() => {
    window.localStorage.setItem('jovie.album-art-swipe-mode', 'off');
  });
  await page.route(previewUrls, async request => {
    const match = previewUrls.exec(request.request().url());
    const cover = coverFiles[Number(match[1]) - 1];
    const body = await readFile(
      new URL(
        `../../apps/web/public/img/releases/${cover}.jpg`,
        import.meta.url
      )
    );
    await request.fulfill({ contentType: 'image/jpeg', body });
  });
}

export async function prepareAlbumArtCapture(page, timeout) {
  const fixture = page.getByTestId('album-art-render-fixture');
  for (const style of ['Neo Pop', 'Chrome Noir']) {
    const preview = fixture.getByRole('img', {
      name: `First Light album art in ${style} style`,
    });
    await preview.waitFor({ state: 'visible', timeout });
    const loaded = await preview.evaluate(async img => {
      await img.decode();
      return img.naturalWidth > 0;
    });
    if (!loaded) throw new Error(`Album-art preview did not load: ${style}`);
  }
  await fixture.scrollIntoViewIfNeeded();
  return {
    state: 'album-art-candidate-previews-loaded',
    presentationOnly: true,
  };
}
