// Teleprompter studio smoke: the returning canary signs in, opens the web
// studio the way chat's Record In App does, records a short take from
// Chromium's fake camera, and checks the take saves, loads from its private
// media route, plays in the Takes sheet, lists in Library and plays from storage
// after the page has let go of the recording. Every smoke take
// on the canary's account is deleted at the end, even when a step fails, so a
// run also clears what an interrupted run left.
//
//   FLOW=./flow-teleprompter.mjs EMAIL=browse-ready+clerk_test@jov.ie \
//     node scripts/golden-path-walk/walk.mjs
import signInReturningCanary from './signin.mjs';

const TAKE_TITLE = 'Synthetic studio smoke';

/** Runs in the page: null once the take plays, otherwise why it did not. */
export async function playTake(video, timeoutMs = 10_000) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('playback did not start')),
      timeoutMs
    );
  });
  try {
    await Promise.race([video.play(), timeout]);
    return null;
  } catch (error) {
    return video.error?.message || error.message;
  } finally {
    clearTimeout(timer);
    video.pause();
  }
}

/** Deletes the canary's own smoke takes: the one just saved and any left over. */
export async function removeSmokeTakes({
  request,
  origin,
  savedTakeId = undefined,
}) {
  const url = `${origin}/api/teleprompter/takes`;
  const takeIds = new Set(savedTakeId ? [savedTakeId] : []);
  const failures = [];
  const attempt = step => step().catch(error => failures.push(error.message));
  await attempt(async () => {
    const listed = await request.get(url);
    if (!listed.ok()) throw new Error(`take list returned ${listed.status()}`);
    const { takes } = await listed.json();
    for (const take of takes)
      if (take.title === TAKE_TITLE) takeIds.add(take.takeId);
  });
  for (const takeId of takeIds)
    await attempt(async () => {
      const removed = await request.delete(`${url}/${takeId}`);
      if (!removed.ok() && removed.status() !== 404)
        throw new Error(`take delete returned ${removed.status()}`);
    });
  if (failures.length) throw new Error(failures.join('; '));
}

/** Runs the check, then the cleanup. A failed check stays the reported error. */
export async function withCleanup(check, cleanup) {
  let failed = false;
  try {
    await check();
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    try {
      await cleanup();
    } catch (error) {
      if (!failed) throw error;
      process.stderr.write(`take cleanup failed: ${error.message}\n`);
    }
  }
}

export default async function flowTeleprompter({
  page,
  snap,
  settle,
  otp,
  email,
  ORIGIN,
  sql,
}) {
  // The studio stores profileId as take metadata only; saving keys on the
  // signed-in user. A marker stands in if the canary's profile is not readable.
  const [profile] =
    await sql`SELECT cp.id FROM creator_profiles cp JOIN users u ON u.id = cp.user_id WHERE u.email = ${email} ORDER BY cp.created_at LIMIT 1`;
  const profileId = profile?.id ?? 'synthetic-studio-smoke';

  await page
    .context()
    .grantPermissions(['camera', 'microphone'], { origin: ORIGIN });
  await signInReturningCanary({ page, snap, settle, otp, email, ORIGIN });

  await page.goto(`${ORIGIN}/app/chat`, { waitUntil: 'domcontentloaded' });
  await settle(4000);
  // Record In App dispatches this event with the proposal's context; the
  // shell's studio host opens on it (TeleprompterStudioHost).
  await page.evaluate(
    detail =>
      globalThis.dispatchEvent(
        new CustomEvent('jovie:teleprompter-start', { detail })
      ),
    {
      profileId,
      kind: 'promo',
      title: TAKE_TITLE,
      script: 'This is a short synthetic take to check the studio records.',
      showcaseVariant: 'direct',
      source: 'chat_proposal',
    }
  );
  const studio = page.getByTestId('teleprompter-studio');
  await studio.waitFor({ state: 'visible', timeout: 20000 });
  const record = page.getByTestId('teleprompter-studio-record');
  await record.waitFor({ state: 'visible', timeout: 20000 });
  // The record button enables once the camera is live; the blocked panel
  // means the browser refused it (permission or Permissions-Policy).
  const ready = await page.waitForFunction(
    () => {
      if (
        document.querySelector(
          '[data-testid="teleprompter-studio-camera-blocked"]'
        )
      )
        return 'blocked';
      const button = document.querySelector(
        '[data-testid="teleprompter-studio-record"]'
      );
      return button instanceof HTMLButtonElement && !button.disabled
        ? 'live'
        : false;
    },
    undefined,
    { timeout: 20000 }
  );
  if ((await ready.jsonValue()) === 'blocked')
    throw new Error('studio camera blocked on production');
  await snap('studio open, camera live', { profileFromDb: Boolean(profile) });

  let savedTakeId;
  await withCleanup(
    async () => {
      const saved = page.waitForResponse(
        r =>
          new URL(r.url()).pathname === '/api/teleprompter/takes' &&
          r.request().method() === 'POST',
        { timeout: 60000 }
      );
      // A teardown after an earlier error must not reject this as an uncaught
      // promise, or the walk dies before writing its evidence.
      saved.catch(() => {});
      await record.click();
      await settle(3500);
      await snap('recording');
      // The dock fades after a pause while recording and returns on pointer
      // move, as a person's mouse would bring it back.
      const box = await record.boundingBox();
      if (box)
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await settle(400);
      await record.click();
      const response = await saved;
      if (!response.ok()) {
        const body = await response.text().catch(() => '');
        throw new Error(
          `take save returned ${response.status()} ${body.slice(0, 200)}`
        );
      }
      const { take } = await response.json();
      savedTakeId = take.takeId;
      await settle(1500);
      await snap('take saved', { takeId: take.takeId });

      const media = await page.request.get(`${ORIGIN}${take.mediaUrl}`, {
        headers: { Range: 'bytes=0-1023' },
      });
      if (!media.ok()) throw new Error(`take media returned ${media.status()}`);

      // The sheet plays the recording the page still holds, so a response from
      // the media route does not prove a creator can watch it (JOV-17833).
      await studio.getByRole('button', { name: /^Takes/u }).click();
      const playbackError = await page
        .getByTestId('teleprompter-studio-takes')
        .locator('video')
        .first()
        .evaluate(playTake);
      if (playbackError)
        throw new Error(
          `take does not play in the Takes sheet: ${playbackError}`
        );
      await snap('take plays in the Takes sheet');

      await page.keyboard.press('Escape');
      await settle(800);
      await page.goto(`${ORIGIN}/app/library`, {
        waitUntil: 'domcontentloaded',
      });
      await page
        .getByText(new RegExp(TAKE_TITLE, 'u'))
        .first()
        .waitFor({ state: 'visible', timeout: 30000 });
      await snap('take listed in library');

      // What a creator who comes back later gets: the stored copy, in a page
      // that no longer holds the recording.
      const stored = await page.evaluateHandle(src => {
        const video = document.createElement('video');
        video.muted = true;
        video.src = src;
        return video;
      }, take.mediaUrl);
      const storedError = await stored.evaluate(playTake);
      if (storedError)
        throw new Error(`take does not play from storage: ${storedError}`);
    },
    () =>
      removeSmokeTakes({ request: page.request, origin: ORIGIN, savedTakeId })
  );
}
