import { expect, type Page, type TestInfo, test } from '@playwright/test';

/**
 * The whole typing flow on the real chat composer, frame by frame.
 *
 * Tim, 2026-12-06: "the typing in composer is jank as hell when you start
 * typing. we need to ensure we test the whole interaction flow." The first
 * keystroke swapped the empty hero pill for the two-row card: the surface grew
 * 34px, and the character just typed jumped 38px up and 44px left.
 *
 * Every step samples the composer on every animation frame while it runs and
 * asserts that:
 * - typing that stays on one line moves nothing (surface, caret field, send,
 *   attach) and records no layout shift;
 * - a real layout change (wrap, new line, clear, send) resolves in one frame:
 *   no frame between the before and after geometry, no transform on the
 *   surface, and the docked bottom edge never moves;
 * - no long animation frame exceeds the budget below.
 */

const PILL_HEIGHT_MAX = 60;
const LINE_HEIGHT = 24;
/**
 * Long-animation-frame tripwire. Measured on the Storybook dev server in
 * headless Chromium (2026-12-06): a quiet run has no frame over 50ms while
 * typing; two workers on four cores peaked at 226ms on one first keystroke.
 * An Actions-panel spy on paste cost 420-670ms, which this catches.
 */
const LONG_FRAME_BUDGET_MS = 300;
const SETTLE_MS = 450;

type Box = { x: number; y: number; width: number; height: number };
type Frame = {
  t: number;
  surface: Box;
  field: Box;
  send: Box;
  attach: Box | null;
  surfaceTransform: string;
  rowTransform: string;
};
type Capture = {
  frames: Frame[];
  shifts: number[];
  longFrames: number[];
};

const STORY_URL = (id: string) =>
  `/iframe.html?id=jovie-components-chatinput--${id}&viewMode=story`;

test('release art follows the chip inset and the mark shares the attach row', async ({
  page,
}) => {
  await page.goto(STORY_URL('release-chip'));
  const art = page.getByTestId('entity-chip-thumbnail');
  await expect(art).toBeVisible();
  await art.evaluate(image => (image as HTMLImageElement).decode());
  const chip = page.getByTestId('entity-chip');
  const geometry = await chip.evaluate(element => {
    const image = element.querySelector('img');
    if (!image) throw new Error('Missing release artwork');
    const outer = element.getBoundingClientRect();
    const inner = image.getBoundingClientRect();
    return {
      top: inner.top - outer.top,
      bottom: outer.bottom - inner.bottom,
      left: inner.left - outer.left,
      right: outer.right - inner.right,
      outerRadius: Number.parseFloat(
        getComputedStyle(element).borderTopLeftRadius
      ),
      innerRadius: Number.parseFloat(
        getComputedStyle(image).borderTopLeftRadius
      ),
      height: inner.height,
    };
  });
  expect(geometry.top).toBeGreaterThan(0);
  expect(geometry.bottom).toBe(geometry.top);
  expect(geometry.left).toBe(geometry.top);
  expect(geometry.right).toBeGreaterThanOrEqual(geometry.top);
  expect(geometry.innerRadius).toBe(geometry.outerRadius - geometry.top);
  expect(geometry.innerRadius).toBeLessThan(geometry.height / 2);

  const mark = page.locator('[data-o-anchor="composer"] svg');
  await expect(mark).toBeVisible();
  const logo = await mark.boundingBox();
  const slot = await page
    .locator('[data-o-anchor="composer"]')
    .locator('..')
    .boundingBox();
  const attach = await page
    .getByRole('button', { name: 'Attachment options' })
    .boundingBox();
  if (!logo || !slot || !attach) throw new Error('Missing composer controls');
  expect(slot).toMatchObject({ width: 32, height: 32 });
  expect(logo).toMatchObject({ width: 28, height: 28 });
  expect(logo.y - slot.y).toBe(2);
  expect(logo.x - slot.x).toBe(2);
  expect(logo.y + logo.height / 2).toBe(attach.y + attach.height / 2);
});

async function openStory(page: Page, id: string) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(STORY_URL(id), { waitUntil: 'domcontentloaded' });
  const input = page.getByRole('textbox', { name: 'Chat message input' });
  await expect(input).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await input.click();
  await expect(input).toBeFocused();
  await page.evaluate(() => {
    const round = (value: number) => Math.round(value * 10) / 10;
    const box = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        x: round(r.x),
        y: round(r.y),
        width: round(r.width),
        height: round(r.height),
      };
    };
    const state = {
      recording: false,
      frames: [] as unknown[],
      shifts: [] as number[],
      longFrames: [] as number[],
    };
    (window as unknown as { __composerProbe: typeof state }).__composerProbe =
      state;
    new PerformanceObserver(list => {
      if (!state.recording) return;
      for (const entry of list.getEntries())
        state.shifts.push((entry as unknown as { value: number }).value);
    }).observe({ type: 'layout-shift' });
    try {
      new PerformanceObserver(list => {
        if (!state.recording) return;
        for (const entry of list.getEntries())
          state.longFrames.push(Math.round(entry.duration));
      }).observe({ type: 'long-animation-frame' });
    } catch {
      // Older engines lack LoAF; the geometry checks still run.
    }
    const tick = (t: number) => {
      if (state.recording) {
        const surface = document.querySelector(
          '[data-testid="chat-composer-surface"]'
        );
        const row = document.querySelector(
          '[data-testid="chat-composer-input-row"]'
        );
        state.frames.push({
          t: Math.round(t),
          surface: box(surface),
          field: box(document.querySelector('textarea')),
          send: box(
            document.querySelector('button[aria-label="Send message"]')
          ),
          attach: box(document.querySelector('button[aria-haspopup]')),
          surfaceTransform: surface ? getComputedStyle(surface).transform : '',
          rowTransform: row ? getComputedStyle(row).transform : '',
        });
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  return input;
}

async function capture(page: Page, act: () => Promise<void>) {
  await page.evaluate(() => {
    const probe = (
      window as unknown as {
        __composerProbe: Capture & {
          recording: boolean;
        };
      }
    ).__composerProbe;
    probe.frames = [];
    probe.shifts = [];
    probe.longFrames = [];
    probe.recording = true;
  });
  await act();
  await page.waitForTimeout(SETTLE_MS);
  return page.evaluate(() => {
    const probe = (
      window as unknown as {
        __composerProbe: Capture & {
          recording: boolean;
        };
      }
    ).__composerProbe;
    probe.recording = false;
    return {
      frames: probe.frames,
      shifts: probe.shifts,
      longFrames: probe.longFrames,
    } as Capture;
  });
}

function key(frame: Frame) {
  return JSON.stringify([
    frame.surface,
    frame.field.x,
    frame.field.y,
    frame.send,
    frame.attach,
  ]);
}

/** Distinct composer geometries seen across the step, in order. */
function geometries(run: Capture) {
  const seen: Frame[] = [];
  for (const frame of run.frames) {
    if (seen.length === 0 || key(seen.at(-1)!) !== key(frame)) seen.push(frame);
  }
  return seen;
}

async function attach(testInfo: TestInfo, name: string, run: Capture) {
  await testInfo.attach(`${name}.json`, {
    body: JSON.stringify(
      {
        frames: run.frames.length,
        geometries: geometries(run),
        shifts: run.shifts,
        longFrames: run.longFrames,
      },
      null,
      2
    ),
    contentType: 'application/json',
  });
}

function expectSmooth(run: Capture) {
  expect(run.frames.length).toBeGreaterThan(5);
  for (const frame of run.frames) {
    // A transform here is a scale/translate layout animation mid-flight.
    expect(frame.surfaceTransform).toBe('none');
    expect(frame.rowTransform).toBe('none');
  }
  for (const duration of run.longFrames)
    expect(duration).toBeLessThanOrEqual(LONG_FRAME_BUDGET_MS);
}

/** Nothing moves: one geometry for the whole step, no layout shift. */
async function expectStill(testInfo: TestInfo, name: string, run: Capture) {
  await attach(testInfo, name, run);
  expectSmooth(run);
  expect(geometries(run)).toHaveLength(1);
  expect(run.shifts).toEqual([]);
}

/**
 * A deliberate size change (wrap, new line, clear, send): the surface only
 * moves one way, each size lands in a single frame with no tween between, no
 * size is ever revisited (a revisit is a flicker), and the docked bottom edge
 * never moves.
 */
async function expectSteps(
  testInfo: TestInfo,
  name: string,
  run: Capture,
  direction: 'grow' | 'shrink',
  maxSteps = 1
) {
  await attach(testInfo, name, run);
  expectSmooth(run);
  const seen = geometries(run);
  expect(seen.length - 1).toBeLessThanOrEqual(maxSteps);
  for (let i = 1; i < seen.length; i++) {
    const delta = seen[i].surface.height - seen[i - 1].surface.height;
    if (direction === 'grow') expect(delta).toBeGreaterThan(0);
    else expect(delta).toBeLessThan(0);
  }
  const bottoms = new Set(
    run.frames.map(f => Math.round(f.surface.y + f.surface.height))
  );
  expect(bottoms.size).toBe(1);
  return seen;
}

async function current(page: Page) {
  const run = await capture(page, async () => {});
  return run.frames.at(-1)!;
}

for (const variant of [
  { story: 'typing-flow', hero: true },
  { story: 'typing-flow-compact', hero: false },
]) {
  test(`${variant.hero ? 'hero' : 'thread'} composer types, grows, pastes, clears and sends without jank`, async ({
    page,
    context,
  }, testInfo) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const input = await openStory(page, variant.story);
    const resting = await current(page);
    if (variant.hero)
      expect(resting.surface.height).toBeLessThan(PILL_HEIGHT_MAX);

    // 1. First character: the moment Tim reported.
    const first = await capture(page, () => page.keyboard.type('H'));
    await expect(input).toHaveValue('H');
    await expectStill(testInfo, 'first-character', first);
    expect(key(first.frames[0])).toBe(key(resting));

    // 2. More characters on the same line.
    const more = await capture(page, () =>
      page.keyboard.type('ey, draft the release note', { delay: 25 })
    );
    await expect(input).toHaveValue('Hey, draft the release note');
    await expectStill(testInfo, 'same-line', more);

    // 3. Type until the draft wraps: into the card, then still.
    const wrapText =
      ' for Friday with the new single, the presave link, and a short thank you to everyone who came out last weekend';
    const wrap = await capture(page, () =>
      page.keyboard.type(wrapText, { delay: 10 })
    );
    // Pill to card at the pill's wrap point, then one more line once the
    // wider card field wraps too.
    const wrapped = await expectSteps(testInfo, 'wrap', wrap, 'grow', 2);
    const card = wrapped.at(-1)!;
    expect(card.surface.height).toBeGreaterThan(resting.surface.height);
    const afterWrap = await capture(page, () =>
      page.keyboard.type(' Thanks', { delay: 25 })
    );
    await expectStill(testInfo, 'after-wrap', afterWrap);

    // 4. Multiline: each new line grows the surface by one line, upward.
    let height = card.surface.height;
    for (const line of ['Line two', 'Line three']) {
      const grow = await capture(page, async () => {
        await page.keyboard.press('Shift+Enter');
        await page.keyboard.type(line, { delay: 10 });
      });
      const steps = await expectSteps(
        testInfo,
        `newline-${line.replace(' ', '-')}`,
        grow,
        'grow'
      );
      const next = steps.at(-1)!.surface.height;
      expect(next - height).toBeCloseTo(LINE_HEIGHT, 0);
      height = next;
    }

    // 5. Clear: back to the resting geometry in one step.
    const clear = await capture(page, async () => {
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.press('Backspace');
    });
    await expect(input).toHaveValue('');
    await expect(input).toBeFocused();
    const cleared = await expectSteps(testInfo, 'clear', clear, 'shrink');
    expect(key(cleared.at(-1)!)).toBe(key(resting));

    // 6. Paste a short line: nothing moves. Paste a long one: one step.
    await page.evaluate(() => navigator.clipboard.writeText('Short paste'));
    const shortPaste = await capture(page, () =>
      page.keyboard.press('ControlOrMeta+V')
    );
    await expect(input).toHaveValue('Short paste');
    await expectStill(testInfo, 'paste-short', shortPaste);
    await page.evaluate(text => navigator.clipboard.writeText(text), wrapText);
    const longPaste = await capture(page, () =>
      page.keyboard.press('ControlOrMeta+V')
    );
    await expectSteps(testInfo, 'paste-long', longPaste, 'grow');

    // 7. Send: the draft goes out, the composer clears and keeps focus,
    //    back at rest in one step.
    const message = await input.inputValue();
    const send = await capture(page, () => page.keyboard.press('Enter'));
    await expect(input).toHaveValue('');
    await expect(input).toBeFocused();
    await expect(page.getByTestId('chat-input-story-sent')).toHaveText(
      JSON.stringify([message])
    );
    const sent = await expectSteps(testInfo, 'send', send, 'shrink');
    expect(key(sent.at(-1)!)).toBe(key(resting));

    // 8. After send, the next first character is as calm as the first.
    const again = await capture(page, () => page.keyboard.type('N'));
    await expect(input).toHaveValue('N');
    await expectStill(testInfo, 'first-character-after-send', again);

    await page.getByTestId('chat-composer-surface').screenshot({
      path: testInfo.outputPath('composer-after-send.png'),
    });
    await testInfo.attach('composer-after-send.png', {
      path: testInfo.outputPath('composer-after-send.png'),
      contentType: 'image/png',
    });
  });
}
