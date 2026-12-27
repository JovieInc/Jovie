// What an agent does to read one page with Chromium today: start, load, take the text.
import { chromium } from '@playwright/test';
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(process.argv[2], { timeout: 30_000 });
await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
process.stdout.write(await page.evaluate(() => document.body.innerText));
await browser.close();
