// Chat media smoke: the returning canary signs in, attaches a still image and
// a short H.264 MP4 to one chat message, sends it, and checks that the image
// renders in the transcript, the video plays in the media canvas (its clock
// advances), and the reply arrives without an error. The conversation is
// deleted at the end, so a run leaves no chat behind.
//
//   FLOW=./flow-chat-media.mjs EMAIL=browse-ready+clerk_test@jov.ie \
//     BROWSER_CHANNEL=chrome node scripts/golden-path-walk/walk.mjs
//
// Use Google Chrome (BROWSER_CHANNEL=chrome): Playwright's bundled Chromium
// has no H.264 decoder, and real uploads are mostly H.264.
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import signInReturningCanary from './signin.mjs';

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/iu;

function makeFixtures() {
  const dir = mkdtempSync(join(tmpdir(), 'chat-media-'));
  const image = join(dir, 'chat-smoke-still.png');
  const video = join(dir, 'chat-smoke-clip.mp4');
  const ffmpeg = (...args) =>
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args]);
  ffmpeg(
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=640x360:rate=1',
    '-frames:v',
    '1',
    image
  );
  ffmpeg(
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=640x360:rate=24:duration=6',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=6',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-movflags',
    '+faststart',
    '-shortest',
    video
  );
  return { image, video };
}

export default async function flowChatMedia({
  page,
  snap,
  settle,
  otp,
  email,
  ORIGIN,
}) {
  const fixtures = makeFixtures();
  await signInReturningCanary({ page, snap, settle, otp, email, ORIGIN });

  await page.goto(`${ORIGIN}/app/chat`, { waitUntil: 'domcontentloaded' });
  const input = page.getByRole('textbox', { name: 'Chat Message Input' });
  await input.waitFor({ state: 'visible', timeout: 30000 });
  await settle(1500);

  // The paperclip opens this hidden input; setting it directly is the same
  // path a picked file takes (useChatFileAttachments).
  await page
    .locator('input[type="file"]:not([data-testid="chat-audio-file-input"])')
    .first()
    .setInputFiles([fixtures.image, fixtures.video]);
  await page
    .locator('[data-upload-state="ready"]')
    .nth(1)
    .waitFor({ state: 'visible', timeout: 120000 });
  await snap('image and video uploaded to the composer');

  let conversationId = null;
  try {
    await input.click();
    await input.pressSequentially('Chat media smoke: a still and a clip.', {
      delay: 10,
    });
    await page.keyboard.press('Enter');

    const userTurn = page.locator('[data-role="user"]').last();
    const imageChip = userTurn.getByTestId('image-attachment-chip-trigger');
    const videoChip = userTurn.getByTestId('video-attachment-chip-trigger');
    await imageChip.waitFor({ state: 'visible', timeout: 30000 });
    await videoChip.waitFor({ state: 'visible', timeout: 30000 });
    conversationId = page.url().match(UUID)?.[0] ?? null;

    // The reply must arrive as text, not an error: the chat models are
    // text-only and get a note about each attachment instead of the file.
    await page
      .locator('[data-role="assistant"]')
      .last()
      .waitFor({ state: 'visible', timeout: 90000 });
    await settle(6000);
    conversationId = conversationId ?? page.url().match(UUID)?.[0] ?? null;
    const alerts = await page
      .getByRole('alert')
      .allInnerTexts()
      .catch(() => []);
    const chatError = alerts.find(t => /went wrong|try again|error/iu.test(t));
    if (chatError) throw new Error(`chat reply failed: ${chatError}`);
    await snap('message sent with image and video', { conversationId });

    // Image: the chip thumbnail and its preview load real pixels.
    await imageChip.click();
    const preview = page
      .getByTestId('image-attachment-popover-content')
      .locator('img');
    await preview.waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForFunction(
      () => {
        const img = document.querySelector(
          '[data-testid="image-attachment-popover-content"] img'
        );
        return img instanceof HTMLImageElement && img.naturalWidth > 0;
      },
      undefined,
      { timeout: 20000 }
    );
    await snap('image renders in chat');
    await page.keyboard.press('Escape');
    await settle(500);

    // Video: the canvas opens and the clock advances, or says it can't play.
    await videoChip.click();
    const viewer = page.getByTestId('media-canvas-viewer');
    await viewer.waitFor({ state: 'visible', timeout: 20000 });
    const outcome = await page.waitForFunction(
      () => {
        if (document.querySelector('[data-testid="media-canvas-unavailable"]'))
          return 'unavailable';
        const video = document.querySelector(
          '[data-testid="media-canvas-viewer"] video'
        );
        return video instanceof HTMLVideoElement && video.currentTime > 1
          ? 'playing'
          : false;
      },
      undefined,
      { timeout: 30000 }
    );
    if ((await outcome.jsonValue()) !== 'playing')
      throw new Error('uploaded MP4 did not play in the media canvas');
    await snap('video plays in chat');
    await page.keyboard.press('Escape');
    await settle(500);
  } finally {
    if (conversationId) {
      const removed = await page.request.delete(
        `${ORIGIN}/api/chat/conversations/${conversationId}`
      );
      if (!removed.ok())
        throw new Error(`conversation delete returned ${removed.status()}`);
    }
  }
}
