import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import {
  compactStageTimings,
  computeStageTimings,
  parseStageEventFeed,
} from '../../../../../scripts/lib/stage-events.mjs';
import { syntheticBrowser } from '../../../../../scripts/lib/synthetic-browser.cjs';
import { assertNoDevChrome } from '../../product-shots/capture-facts';

const ROUTE = '/demo/founder-video';
const SURFACE = '[data-testid="founder-demo-recording-surface"]';
const CHAT_LAYER = 'div:has(> article)';
const PANEL = `${SURFACE} > ${CHAT_LAYER}`;
const DPR = 2;
const SCENE = fileURLToPath(new URL('./floating-panel.py', import.meta.url));

async function capture(baseUrl: string, screenshot: string) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage(
      syntheticBrowser({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: DPR,
        colorScheme: 'dark',
        reducedMotion: 'no-preference',
        locale: 'en-US',
        timezoneId: 'UTC',
      })
    );
    await page.clock.install({ time: new Date('2026-06-02T12:00:00Z') });
    const response = await page.goto(new URL(ROUTE, baseUrl).href, {
      waitUntil: 'domcontentloaded',
      timeout: 120_000,
    });
    if (!response?.ok())
      throw new Error(`Capture route returned ${response?.status()}`);
    const panel = page.locator(PANEL);
    await panel
      .getByRole('heading', { name: 'The Deep End Weekend Launch' })
      .waitFor();
    // Advance the real recording to the approval scene without wall-time sleeps.
    await page.clock.fastForward(48_000);
    const approval = panel.getByRole('button', { name: 'Approve Launch' });
    await approval.waitFor({ state: 'visible' });
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const box = await panel.boundingBox();
    if (!box) throw new Error('Founder demo chat panel has no capture bounds');
    await assertNoDevChrome(page, PANEL, box);
    const pixels = await panel.screenshot({
      path: screenshot,
      animations: 'disabled',
      caret: 'hide',
      omitBackground: true,
      style: `
        html, body, ${SURFACE} {
          background: transparent !important;
        }
        ${SURFACE} > :not(${CHAT_LAYER}) {
          visibility: hidden !important;
        }
        ${PANEL} {
          background-color: var(--app-shell-content-surface) !important;
          backdrop-filter: none !important;
        }
      `,
    });
    const info = await sharp(pixels).metadata();
    if (
      info.width !== Math.round(box.width * DPR) ||
      info.height !== Math.round(box.height * DPR)
    ) {
      throw new Error(
        'Chat screenshot does not match the native 2x capture bounds'
      );
    }
    return {
      browser: browser.version(),
      route: ROUTE,
      selector: PANEL,
      dpr: DPR,
      width: info.width,
      height: info.height,
      sha256: createHash('sha256').update(pixels).digest('hex'),
    };
  } finally {
    await browser.close();
  }
}

export async function renderBakedUi(args: readonly string[]) {
  const { values } = parseArgs({
    args: [...args],
    options: {
      'base-url': { type: 'string', default: 'http://localhost:3100' },
      'out-dir': { type: 'string' },
      'still-only': { type: 'boolean', default: false },
    },
  });
  if (!values['out-dir'])
    throw new Error('--out-dir must name a new output directory');
  const out = path.resolve(values['out-dir']);
  if (existsSync(out)) throw new Error(`Output already exists: ${out}`);
  const stage = mkdtempSync(path.join(path.dirname(out), '.baked-ui-'));
  const entityId = randomUUID();
  const screenshot = path.join(stage, 'source.png');
  const feed = path.join(stage, 'stage-events.ndjson');
  async function measure<T>(stageName: string, run: () => T | Promise<T>) {
    const enteredAt = new Date().toISOString();
    let outcome = 'failed';
    try {
      const result = await run();
      outcome = 'completed';
      return result;
    } finally {
      const event = JSON.stringify({
        schema: 'jovie-stage-event/v1',
        entityType: 'baked-ui-render',
        entityId,
        stage: stageName,
        enteredAt,
        exitedAt: new Date().toISOString(),
        actor: 'shots:bake-ui',
        outcome,
        sourceReceipt: `baked-ui:${entityId}`,
      });
      console.error(event);
      appendFileSync(feed, event + '\n');
    }
  }
  try {
    const facts = await measure('capture', () =>
      capture(values['base-url'], screenshot)
    );
    await measure('render', () =>
      execFileSync(
        'blender',
        [
          '--background',
          '--factory-startup',
          '--python-exit-code',
          '1',
          '--python',
          SCENE,
          '--',
          screenshot,
          stage,
          values['still-only'] ? 'still' : 'loop',
        ],
        { stdio: 'inherit' }
      )
    );
    await measure('encode', async () => {
      const still = path.join(stage, 'still.png');
      const info = await sharp(still)
        .webp({ quality: 88, effort: 6 })
        .toFile(path.join(stage, 'floating-panel.webp'));
      if (info.width !== 1920 || info.height !== 800)
        throw new Error('Unexpected still dimensions');
      if (!values['still-only']) {
        execFileSync(
          'ffmpeg',
          [
            '-v',
            'error',
            '-framerate',
            '24',
            '-i',
            path.join(stage, 'frame-%03d.png'),
            '-c:v',
            'libx264',
            '-crf',
            '19',
            '-pix_fmt',
            'yuv420p',
            '-movflags',
            '+faststart',
            '-threads',
            '1',
            path.join(stage, 'floating-panel.mp4'),
          ],
          { stdio: 'inherit' }
        );
        for (let frame = 0; frame < 120; frame += 1) {
          rmSync(
            path.join(stage, `frame-${String(frame).padStart(3, '0')}.png`)
          );
        }
      }
      rmSync(still);
    });
    await measure('bundle-ready', () =>
      writeFileSync(
        path.join(stage, 'capture.json'),
        JSON.stringify(facts, null, 2) + '\n'
      )
    );
    const manifest = JSON.parse(
      readFileSync(
        new URL(
          '../../../../../docs/metrics/stage-manifest.json',
          import.meta.url
        ),
        'utf8'
      )
    );
    const { events, rejected } = parseStageEventFeed(
      readFileSync(feed, 'utf8'),
      manifest
    );
    if (rejected.length) throw new Error(JSON.stringify(rejected));
    const timings = compactStageTimings(computeStageTimings(events, manifest));
    writeFileSync(
      path.join(stage, 'stage-timings.json'),
      JSON.stringify(timings, null, 2) + '\n'
    );
    // Same-parent rename publishes the complete bundle atomically.
    renameSync(stage, out);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  renderBakedUi(process.argv.slice(2)).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
