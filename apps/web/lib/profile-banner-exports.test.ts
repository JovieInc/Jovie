import { describe, expect, it } from 'vitest';
import {
  BANNER_TARGETS,
  type BannerTarget,
  minimumMasterSize,
  planBannerExport,
  planBannerExports,
  type Rect,
} from './profile-banner-exports';

const MASTER = { width: 5120, height: 2880 };
const CENTRED_FACE: Rect = { x: 2360, y: 1040, width: 400, height: 500 };

function inside(outer: Rect, inner: Rect) {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

function target(id: BannerTarget['id']): BannerTarget {
  const found = BANNER_TARGETS.find(t => t.id === id);
  if (!found) throw new Error(`missing target ${id}`);
  return found;
}

describe('banner target specs', () => {
  it('matches the official numbers read on the platform help pages', () => {
    expect(target('spotify-header').minimumUpload).toEqual({
      width: 2660,
      height: 1140,
    });
    expect(target('spotify-header').maxBytes).toEqual({
      value: 20 * 1024 * 1024,
      basis: 'official',
    });
    expect(target('youtube-banner').minimumUpload).toEqual({
      width: 2048,
      height: 1152,
    });
    expect(target('youtube-banner').maxBytes.value).toBe(6 * 1024 * 1024);
    expect(target('youtube-banner').faceSafe.rect).toEqual({
      x: 508,
      y: 508,
      width: 1544,
      height: 423,
    });
    expect(target('x-header').exportSize).toEqual({ width: 1500, height: 500 });
    expect(target('x-header').deviceCrops[0]?.rect).toEqual({
      x: 0,
      y: 60,
      width: 1500,
      height: 380,
    });
  });

  it.each(BANNER_TARGETS.map(t => [t.id, t] as const))(
    '%s keeps its face-safe zone clear of platform UI and inside every device crop',
    (_id, t) => {
      const bounds = { x: 0, y: 0, ...t.exportSize };
      expect(inside(bounds, t.faceSafe.rect)).toBe(true);
      for (const zone of t.avoid) {
        const r = zone.rect;
        const s = t.faceSafe.rect;
        const overlaps =
          r.x < s.x + s.width &&
          s.x < r.x + r.width &&
          r.y < s.y + s.height &&
          s.y < r.y + r.height;
        expect(overlaps).toBe(false);
      }
      for (const crop of t.deviceCrops) {
        expect(inside(crop.rect, t.faceSafe.rect)).toBe(true);
      }
    }
  );

  it('cites a source for every target that claims an official number', () => {
    for (const t of BANNER_TARGETS) {
      const claimsOfficial =
        t.maxBytes.basis === 'official' ||
        t.acceptedFormats.basis === 'official' ||
        t.faceSafe.basis === 'official' ||
        t.deviceCrops.some(c => c.basis === 'official');
      if (claimsOfficial) expect(t.sources.length).toBeGreaterThan(0);
    }
  });

  it('exports only formats each platform accepts', () => {
    for (const t of BANNER_TARGETS) {
      expect(t.acceptedFormats.value).toContain(t.exportFormat);
    }
  });
});

describe('planBannerExports', () => {
  it('plans every target from one centred face with no issues', () => {
    const plans = planBannerExports(MASTER, CENTRED_FACE);
    expect(plans.map(p => p.targetId)).toEqual(BANNER_TARGETS.map(t => t.id));
    for (const plan of plans) expect(plan.issues).toEqual([]);
  });

  it('crops at the export aspect ratio, so the face is never stretched', () => {
    for (const plan of planBannerExports(MASTER, CENTRED_FACE)) {
      const t = target(plan.targetId);
      const cropAspect = plan.crop.width / plan.crop.height;
      const outAspect = t.exportSize.width / t.exportSize.height;
      expect(Math.abs(cropAspect / outAspect - 1)).toBeLessThan(0.002);
      expect(plan.faceInExport.width / plan.faceInExport.height).toBeCloseTo(
        CENTRED_FACE.width / CENTRED_FACE.height,
        6
      );
    }
  });

  it('keeps every crop inside the master', () => {
    for (const plan of planBannerExports(MASTER, CENTRED_FACE)) {
      expect(inside({ x: 0, y: 0, ...MASTER }, plan.crop)).toBe(true);
    }
  });

  it('flags a face at the edge instead of hiding it under a crop', () => {
    const edgeFace = { x: 200, y: 1040, width: 400, height: 500 };
    const x = planBannerExport(MASTER, edgeFace, target('x-header'));
    expect(x.issues).toContain('face-outside-safe-area');
    expect(x.issues).toContain('face-under-platform-ui');
    const yt = planBannerExport(MASTER, edgeFace, target('youtube-banner'));
    expect(yt.issues).toContain('face-cropped-on-device');
  });

  it('flags a face too large for the YouTube mobile safe area', () => {
    const closeUp = { x: 1960, y: 640, width: 1200, height: 1400 };
    const yt = planBannerExport(MASTER, closeUp, target('youtube-banner'));
    expect(yt.issues).toContain('face-outside-safe-area');
  });

  it('fails YouTube when the face sits above the centre of a 16:9 master', () => {
    const highFace = { x: 2380, y: 980, width: 360, height: 460 };
    const yt = planBannerExport(MASTER, highFace, target('youtube-banner'));
    expect(yt.issues).toEqual([
      'face-outside-safe-area',
      'face-cropped-on-device',
    ]);
  });

  it('flags a master too small to export without upscaling', () => {
    const small = { width: 1920, height: 1080 };
    const face = { x: 900, y: 400, width: 120, height: 150 };
    const plan = planBannerExport(small, face, target('spotify-header'));
    expect(plan.issues).toContain('upscale-required');
  });
});

describe('minimumMasterSize', () => {
  it('needs no upscale for any target at the returned size', () => {
    const size = minimumMasterSize(16 / 9);
    expect(size).toEqual({ width: 2800, height: 1575 });
    const face = {
      x: size.width / 2 - 50,
      y: size.height / 2 - 60,
      width: 100,
      height: 120,
    };
    for (const plan of planBannerExports(size, face)) {
      expect(plan.issues).not.toContain('upscale-required');
    }
  });
});
