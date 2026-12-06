// @vitest-environment node
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderBakedUi } from './render';

vi.mock('node:child_process', () => ({ execFileSync: vi.fn() }));
vi.mock('@playwright/test', () => ({ chromium: { launch: vi.fn() } }));
vi.mock('../../product-shots/capture-facts', () => ({
  assertNoDevChrome: vi.fn(async () => undefined),
}));

describe('offline product render', () => {
  let root: string;
  let out: string;
  const close = vi.fn(async () => undefined);
  const goto = vi.fn(async (_url: string) => ({
    ok: () => true,
    status: () => 200,
  }));
  const boundingBox = vi.fn(async () => ({ x: 0, y: 0, width: 2, height: 2 }));
  const screenshot = vi.fn(async ({ path: target }: { path: string }) => {
    await sharp({
      create: { width: 4, height: 4, channels: 3, background: '#444444' },
    })
      .png()
      .toFile(target);
    return readFileSync(target);
  });
  const fastForward = vi.fn(async () => undefined);

  beforeEach(async () => {
    root = mkdtempSync(path.join(tmpdir(), 'baked-ui-test-'));
    out = path.join(root, 'bundle');
    const stillFixture = path.join(root, 'still-fixture.png');
    await sharp({
      create: { width: 1920, height: 800, channels: 3, background: '#222222' },
    })
      .png()
      .toFile(stillFixture);

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const waitFor = vi.fn(async () => undefined);
    vi.mocked(chromium.launch).mockResolvedValue({
      close,
      version: () => 'test-chromium',
      newPage: async () => ({
        goto,
        clock: { install: async () => undefined, fastForward },
        evaluate: async () => undefined,
        locator: () => ({
          getByRole: () => ({ waitFor }),
          boundingBox,
          screenshot,
        }),
      }),
    } as unknown as Awaited<ReturnType<typeof chromium.launch>>);

    vi.mocked(execFileSync).mockImplementation((command, args) => {
      if (!Array.isArray(args)) throw new Error('Expected render arguments');
      if (command !== 'blender')
        throw new Error('Unexpected encoder in still mode');
      copyFileSync(stillFixture, path.join(args.at(-2)!, 'still.png'));
      return Buffer.alloc(0);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('publishes the native capture, 2x still and timing receipts as a bundle', async () => {
    await renderBakedUi(['--out-dir', out, '--still-only']);
    expect(goto.mock.calls[0]?.[0]).toBe(
      'http://localhost:3100/demo/founder-video'
    );
    expect(fastForward).toHaveBeenCalledWith(48_000);
    expect(close).toHaveBeenCalledOnce();
    expect(execFileSync).toHaveBeenCalledOnce();
    expect(readdirSync(out).sort()).toEqual([
      'capture.json',
      'floating-panel.webp',
      'source.png',
      'stage-events.ndjson',
      'stage-timings.json',
    ]);
    const capture = JSON.parse(
      readFileSync(path.join(out, 'capture.json'), 'utf8')
    );
    expect(capture).toMatchObject({ dpr: 2, width: 4, height: 4 });
    expect(capture.sha256).toMatch(/^[a-f0-9]{64}$/);
    const still = await sharp(path.join(out, 'floating-panel.webp')).metadata();
    expect(still).toMatchObject({ width: 1920, height: 800, format: 'webp' });
  });

  it('discards the staged files when Blender fails', async () => {
    vi.mocked(execFileSync).mockImplementationOnce(() => {
      throw new Error('Blender failed');
    });
    await expect(
      renderBakedUi(['--out-dir', out, '--still-only'])
    ).rejects.toThrow('Blender failed');
    expect(existsSync(out)).toBe(false);
    expect(readdirSync(root)).toEqual(['still-fixture.png']);
  });

  it('rejects a capture whose bounds disagree with the native pixel ratio', async () => {
    boundingBox.mockResolvedValueOnce({ x: 0, y: 0, width: 3, height: 2 });
    await expect(renderBakedUi(['--out-dir', out])).rejects.toThrow(
      'native 2x capture bounds'
    );
    expect(close).toHaveBeenCalledOnce();
    expect(execFileSync).not.toHaveBeenCalled();
    expect(existsSync(out)).toBe(false);
  });
});
