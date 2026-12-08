// Chat media smoke: the returning canary signs in, attaches a still image and
// a short H.264 MP4 to one chat message, sends it, and checks that the image
// renders after reload, the video plays in the media canvas (its clock
// advances), and the reply arrives without an error. The conversation is
// deleted at the end, so a run leaves no chat behind.
//
//   FLOW=./flow-chat-media.mjs EMAIL=browse-ready+clerk_test@jov.ie \
//     BROWSER_CHANNEL=chrome node scripts/golden-path-walk/walk.mjs
//
// Add MOBILE=1 to repeat at the mobile viewport.
// Use Google Chrome (BROWSER_CHANNEL=chrome): Playwright's bundled Chromium
// has no H.264 decoder, and real uploads are mostly H.264.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import signInReturningCanary from './signin.mjs';

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/iu;

// Chrome draws the fixtures itself, so the run needs no ffmpeg (runners don't
// ship it) and no binary in the repo: a 640x360 PNG from a canvas, and a 6 s
// H.264 MP4 recorded from that canvas with MediaRecorder.
async function makeFixtures(page) {
  const { png, mp4 } = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext('2d');
    const colors = [
      '#e5e5e5',
      '#d4c84a',
      '#4ac8d4',
      '#4ad46a',
      '#c84ad4',
      '#d44a4a',
      '#4a5ad4',
    ];
    const draw = ms => {
      colors.forEach((color, i) => {
        ctx.fillStyle = color;
        ctx.fillRect(
          (i * 640) / colors.length,
          0,
          640 / colors.length + 1,
          360
        );
      });
      ctx.fillStyle = '#111';
      ctx.fillRect(0, 280, 640, 80);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 40px sans-serif';
      ctx.fillText(`chat smoke ${(ms / 1000).toFixed(1)} s`, 24, 334);
    };
    const toBase64 = bytes => {
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000)
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(bin);
    };

    draw(0);
    const still = canvas.toDataURL('image/png').split(',')[1];

    const mimeType = [
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4;codecs=avc1',
      'video/mp4',
    ].find(type => MediaRecorder.isTypeSupported(type));
    if (!mimeType) throw new Error('this Chrome cannot record an H.264 MP4');
    const recorder = new MediaRecorder(canvas.captureStream(24), {
      mimeType,
      videoBitsPerSecond: 600_000,
    });
    const chunks = [];
    recorder.ondataavailable = event => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    const stopped = new Promise(resolve => {
      recorder.onstop = resolve;
    });
    recorder.start(500);
    const started = performance.now();
    await new Promise(resolve => {
      const timer = setInterval(() => {
        const ms = performance.now() - started;
        draw(ms);
        if (ms >= 6000) {
          clearInterval(timer);
          resolve();
        }
      }, 1000 / 24);
    });
    recorder.stop();
    await stopped;
    const clip = new Uint8Array(await new Blob(chunks).arrayBuffer());
    if (clip.length < 1024)
      throw new Error(`recorded MP4 is ${clip.length} bytes`);
    return { png: still, mp4: toBase64(clip) };
  });

  const dir = mkdtempSync(join(tmpdir(), 'chat-media-'));
  const image = join(dir, 'chat-smoke-still.png');
  const video = join(dir, 'chat-smoke-clip.mp4');
  writeFileSync(image, Buffer.from(png, 'base64'));
  writeFileSync(video, Buffer.from(mp4, 'base64'));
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
  await signInReturningCanary({ page, snap, settle, otp, email, ORIGIN });

  await page.goto(`${ORIGIN}/app/chat`, { waitUntil: 'domcontentloaded' });
  const input = page.getByRole('textbox', { name: 'Chat Message Input' });
  await input.waitFor({ state: 'visible', timeout: 30000 });
  await settle(1500);
  const fixtures = await makeFixtures(page);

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

    if (!conversationId) throw new Error('sent chat has no conversation URL');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await imageChip.waitFor({ state: 'visible', timeout: 30000 });
    await videoChip.waitFor({ state: 'visible', timeout: 30000 });
    await snap('image and video remain after reload', { conversationId });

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
