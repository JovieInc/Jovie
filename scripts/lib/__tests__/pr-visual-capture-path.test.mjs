import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import {
  buildCaptureArtifactPaths,
  readTrustedCapture,
} from '../../../.github/scripts/pr-visual-review.mjs';

import { compareShellGeometry } from '../../../.github/scripts/pr-visual-shell-geometry.mjs';

describe('PR visual capture artifact paths', () => {
  it('writes beneath the output directory but records an artifact-relative path', () => {
    expect(
      buildCaptureArtifactPaths({
        outDir: 'pr-visual-artifacts',
        route: '/',
        viewportName: 'desktop',
      })
    ).toEqual({
      artifactPath: 'home-desktop.png',
      outputPath: join('pr-visual-artifacts', 'home-desktop.png'),
    });
  });

  it('sanitizes nested routes without reintroducing the artifact directory', () => {
    expect(
      buildCaptureArtifactPaths({
        outDir: '/tmp/pr-visual-artifacts',
        route: '/app/chat',
        viewportName: 'mobile',
      })
    ).toEqual({
      artifactPath: 'app-chat-mobile.png',
      outputPath: join('/tmp/pr-visual-artifacts', 'app-chat-mobile.png'),
    });
  });

  it('rejects an empty viewport name before creating an ambiguous artifact', () => {
    expect(() =>
      buildCaptureArtifactPaths({
        outDir: 'pr-visual-artifacts',
        route: '/',
        viewportName: '---',
      })
    ).toThrow('Capture viewport name is required');
  });

  it('round-trips the recorded path through the trusted artifact reader', async () => {
    const artifactDir = await mkdtemp(join(tmpdir(), 'pr-visual-artifact-'));
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from('capture-path-contract'),
    ]);
    try {
      const { artifactPath, outputPath } = buildCaptureArtifactPaths({
        outDir: artifactDir,
        route: '/',
        viewportName: 'desktop',
      });
      await writeFile(outputPath, png);
      await expect(
        readTrustedCapture(artifactDir, artifactPath)
      ).resolves.toEqual(png);
    } finally {
      await rm(artifactDir, { recursive: true, force: true });
    }
  });
});

describe('PR visual shell geometry', () => {
  it('routes shared header edits to their live shell variants', () => {
    expect(
      routeChangedFiles([
        'apps/web/components/features/dashboard/organisms/DashboardHeader.tsx',
        'apps/web/components/features/dashboard/organisms/SettingsSection.tsx',
      ]).routes
    ).toEqual(['/app/chat', '/app/settings/account']);
  });

  function screen(route, headerHeight = 48) {
    return {
      route,
      viewport: 'desktop',
      boxes: {
        sidebar: { x: 0, y: 0, width: 240, height: 900 },
        header: { x: 248, y: 0, width: 1192, height: headerHeight },
        title: { x: 260, y: 12, width: 48, height: 20 },
        content: { x: 248, y: headerHeight, width: 1192, height: 852 },
        primaryAction: null,
      },
      titleBaseline: 28,
    };
  }

  it('passes matching screens and accepts at most one pixel of cross-screen drift', () => {
    expect(
      compareShellGeometry([screen('/app/chat'), screen('/app/tasks')])
    ).toEqual({ ok: true, drift: [] });
    expect(
      compareShellGeometry([screen('/app/chat'), screen('/app/tasks', 49)]).ok
    ).toBe(true);
  });

  it('fails a fixture screen with a header four pixels taller', () => {
    expect(
      compareShellGeometry([screen('/app/tasks', 52), screen('/app/chat')])
    ).toEqual({
      ok: false,
      drift: [
        {
          viewport: 'desktop',
          routes: ['/app/chat', '/app/tasks'],
          metric: 'headerHeight',
          values: [48, 52],
          delta: 4,
        },
      ],
    });
  });

  it('keeps viewports independent and checks the grid on single-screen captures', () => {
    const desktop = screen('/app/chat');
    const mobile = { ...screen('/app/chat', 56), viewport: 'mobile' };
    mobile.boxes.sidebar = null;
    mobile.boxes.title.x = 17;
    expect(compareShellGeometry([mobile, desktop])).toEqual({
      ok: false,
      drift: [
        {
          viewport: 'mobile',
          routes: ['/app/chat'],
          metric: 'title.leftGrid',
          values: [17],
          delta: 1,
        },
      ],
    });
  });
});
