// With local Storybook on port 6006, run node apps/web/scripts/capture-changelog-pictures.mjs.
// Add synthetic stories and their 16:9 crops here. Never use an account session.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { assertChangelogFonts } from '../../../scripts/lib/customer-changelog-editorial.mjs';
import { syntheticBrowser } from '../../../scripts/lib/synthetic-browser.cjs';

// Use a new name when changing a published crop. The CDN caches image paths for a year.
const origin = 'http://127.0.0.1:6006';
const shots = [
  {
    name: 'pricing-signup-plan-v2',
    story: 'marketing-recipes-pricingproduction--pricing',
    readyText: 'Jovie Pro',
    clip: { x: 142, y: 280, width: 896, height: 504 },
  },
  {
    name: 'signup-checkout-fallback-v2',
    story: 'onboarding-onboardingcheckoutclient--offer',
    readyText: 'Jovie Pro',
    clip: { x: 342, y: 80, width: 496, height: 279 },
  },
];

async function loadProductFonts() {
  // Storybook omits the next/font setup in app/layout.tsx.
  for (const [name, family, weight] of [
    ['Inter', 'Inter Variable', '100 900'],
    ['Satoshi', 'Satoshi', '300 900'],
  ]) {
    const face = new FontFace(family, 'url(/fonts/' + name + '-Latin.woff2)', {
      weight,
    });
    document.fonts.add(await face.load());
    document.documentElement.style.setProperty(
      '--font-' + name.toLowerCase(),
      '"' + family + '"'
    );
  }
  await document.fonts.ready;
}

async function renderedFonts(page, clip) {
  const session = await page.context().newCDPSession(page);
  await session.send('DOM.enable');
  await session.send('CSS.enable');
  const { root } = await session.send('DOM.getDocument');
  const selector = '#storybook-root *';
  const { nodeIds } = await session.send('DOM.querySelectorAll', {
    nodeId: root.nodeId,
    selector,
  });
  const indexes = await page.evaluate(
    ({ selector, clip }) =>
      [...document.querySelectorAll(selector)].flatMap((el, index) => {
        const r = el.getBoundingClientRect();
        if (
          !r.width ||
          !r.height ||
          r.right <= clip.x ||
          r.bottom <= clip.y ||
          r.left >= clip.x + clip.width ||
          r.top >= clip.y + clip.height
        )
          return [];
        return [...el.childNodes].some(
          n => n.nodeType === Node.TEXT_NODE && n.textContent.trim()
        )
          ? [index]
          : [];
      }),
    { selector, clip }
  );
  if (!indexes.length) throw new Error('Empty changelog crop');
  const faces = new Set();
  for (const index of indexes) {
    const { fonts } = await session.send('CSS.getPlatformFontsForNode', {
      nodeId: nodeIds[index],
    });
    assertChangelogFonts(fonts);
    for (const font of fonts) faces.add(font.familyName);
  }
  return [...faces].sort();
}

export async function captureStory(page, { story, readyText, clip }) {
  await page.route('**/*', route =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort()
  );
  await page.goto(origin + '/iframe.html?viewMode=story&id=' + story);
  await page
    .locator('#storybook-root')
    .getByText(readyText, { exact: true })
    .first()
    .waitFor();
  await page.evaluate(loadProductFonts);
  const fonts = await renderedFonts(page, clip);
  const image = await page.screenshot({ clip, animations: 'disabled' });
  return { image, fonts };
}

if (import.meta.main) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  });
  const captures = {};
  const pictures = new Map();
  try {
    for (const { name, story, readyText, clip } of shots) {
      const page = await browser.newPage(
        syntheticBrowser({
          viewport: { width: 1180, height: 850 },
          deviceScaleFactor: 2,
          colorScheme: 'dark',
          reducedMotion: 'reduce',
        })
      );
      const { image, fonts } = await captureStory(page, {
        story,
        readyText,
        clip,
      });
      const bytes = await sharp(image).webp({ quality: 95 }).toBuffer();
      const src = '/images/changelog/' + name + '.webp';
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      captures[src] = { sha256, fonts };
      pictures.set(src, bytes);
      await page.close();
    }
    // Validate the full set before replacing any published image.
    for (const [src, bytes] of pictures) {
      writeFileSync(new URL('../public' + src, import.meta.url), bytes);
    }
    writeFileSync(
      new URL('../data/customer-changelog-captures.json', import.meta.url),
      JSON.stringify(captures, null, 2) + '\n'
    );
  } finally {
    await browser.close();
  }
}
