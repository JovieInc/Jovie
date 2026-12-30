import type { Page } from '@playwright/test';
import { describe, expect, it, vi } from 'vitest';
import { CAPTURE_PADDING } from '@/lib/screenshots/dashboard-scenarios';
import { getScreenshotScenario } from '@/lib/screenshots/registry';
import {
  captureLocator,
  waitForImages,
} from '../../product-screenshots/helpers';

describe('product screenshot helpers', () => {
  it('treats an image-free container as settled', async () => {
    const waitForFunction = vi.fn(
      async (predicate: (selector: string) => boolean, selector: string) => {
        document.body.replaceChildren();
        expect(predicate(selector)).toBe(true);
      }
    );

    await waitForImages({ waitForFunction } as unknown as Page);

    expect(waitForFunction).toHaveBeenCalledOnce();
  });

  it('keeps the page around a cropped element that has no inset of its own', async () => {
    const id = 'dashboard-release-sidebar-platforms-desktop';
    expect(getScreenshotScenario(id)?.captureTarget).toBe('locator');
    const padding = CAPTURE_PADDING[id] ?? 0;
    expect(padding).toBeGreaterThan(0);
    const target = {
      first: () => target,
      screenshot: vi.fn(),
      scrollIntoViewIfNeeded: vi.fn(async () => undefined),
      boundingBox: vi.fn(async () => ({
        x: 100,
        y: 50,
        width: 300,
        height: 200,
      })),
    };
    const page = { locator: vi.fn(() => target), screenshot: vi.fn() };

    await captureLocator(page as unknown as Page, 'card', 'out.png', padding);

    expect(target.screenshot).not.toHaveBeenCalled();
    expect(page.screenshot).toHaveBeenCalledWith(
      expect.objectContaining({
        clip: {
          x: 100 - padding,
          y: 50 - padding,
          width: 300 + padding * 2,
          height: 200 + padding * 2,
        },
      })
    );
  });
});
