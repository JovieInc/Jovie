import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  buildCaptureArtifactPaths,
  readTrustedCapture,
} from '../../../.github/scripts/pr-visual-review.mjs';

import {
  compareShellGeometry,
  measureShellGeometry,
  parityVerdict,
  writeShellGeometry,
} from '../../../.github/scripts/pr-visual-shell-geometry.mjs';
import {
  evaluateShellGeometry,
  nextFloors,
  runShellGeometryGate,
} from '../../../.github/scripts/pr-visual-shell-geometry-gate.mjs';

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

describe('PR visual shell geometry', () => {
  it('measures the common content edge when a route adds an inline inset', async () => {
    const box = x => ({
      getClientRects: () => [{}],
      checkVisibility: () => true,
      getBoundingClientRect: () => ({
        x,
        y: 48,
        width: 100,
        height: 100,
        left: x,
        right: x + 100,
      }),
    });
    const measureContent = async (routeInset, shellLeft = 260) => {
      const elements = {
        '[data-testid="dashboard-header"]': [box(shellLeft)],
        '[data-app-shell-content-inset="true"]': [box(shellLeft)],
        '[data-testid="app-shell-scroll"]': [box(shellLeft + routeInset)],
      };
      const frame = {
        ...box(0),
        querySelectorAll: selector =>
          selector.split(', ').flatMap(key => elements[key] ?? []),
      };
      const page = {
        evaluate: (callback, selectors) =>
          runInNewContext(`(${callback.toString()})(selectors)`, {
            selectors,
            document: {
              fonts: { ready: Promise.resolve() },
              querySelectorAll: () => [frame],
            },
            window: { innerWidth: 1440 },
          }),
      };
      return (await measureShellGeometry(page)).boxes.content.x;
    };
    expect(await measureContent(0)).toBe(260);
    expect(await measureContent(8)).toBe(260);
    expect(await measureContent(8, 264)).toBe(264);
  });

  it.each([true, false])(
    'classifies the measured title by the explicit large marker (%s)',
    async marked => {
      const title = {
        getClientRects: () => [{}],
        checkVisibility: () => true,
        getBoundingClientRect: () => ({
          x: 20,
          y: 56,
          width: 350,
          height: 40,
          right: 370,
          left: 20,
        }),
        getAttribute: key =>
          marked && key === 'data-shell-large-title' ? 'true' : null,
        insertBefore: () => {},
      };
      const frame = {
        ...title,
        querySelectorAll: selector =>
          selector.includes('settings-shell-content') ? [title] : [],
      };
      const page = {
        evaluate: (callback, selectors) =>
          runInNewContext(`(${callback.toString()})(selectors)`, {
            selectors,
            window: { innerWidth: 390 },
            NodeFilter: { SHOW_TEXT: 4 },
            document: {
              fonts: { ready: Promise.resolve() },
              querySelectorAll: () => [frame],
              createTreeWalker: () => ({
                nextNode: () => true,
                currentNode: { textContent: 'Settings', parentElement: title },
              }),
              createElement: () => ({
                style: {},
                getBoundingClientRect: () => ({ bottom: 86 }),
                remove: () => {},
              }),
            },
          }),
      };
      const measured = await measureShellGeometry(page);
      expect(measured.titleBaseline).toBe(marked ? null : 86);
      expect(measured.largeTitleBaseline).toBe(marked ? 86 : undefined);
    }
  );

  it('passes matching screens and accepts at most one pixel of cross-screen drift', () => {
    expect(
      compareShellGeometry([screen('/app/chat'), screen('/app/tasks')])
    ).toEqual({
      ok: true,
      parity: 'measured',
      drift: [],
      coverage: {
        desktop: { captured: 2, populated: 2, status: 'compared' },
      },
    });
    expect(
      compareShellGeometry([screen('/app/chat'), screen('/app/tasks', 49)]).ok
    ).toBe(true);
  });

  it('fails a fixture screen with a header four pixels taller', () => {
    expect(
      compareShellGeometry([screen('/app/tasks', 52), screen('/app/chat')])
    ).toEqual({
      ok: false,
      parity: 'measured',
      drift: [
        {
          viewport: 'desktop',
          routes: ['/app/chat', '/app/tasks'],
          metric: 'headerHeight',
          values: [48, 52],
          delta: 4,
        },
      ],
      coverage: {
        desktop: { captured: 2, populated: 2, status: 'compared' },
      },
    });
  });

  it('records a required landmark that failed to render as drift instead of parity', () => {
    const source = screen('/app/tasks');
    const unheadered = {
      ...source,
      boxes: { ...source.boxes, header: null },
    };
    const result = compareShellGeometry([screen('/app/chat'), unheadered]);
    expect(result.ok).toBe(false);
    expect(result.drift).toContainEqual({
      viewport: 'desktop',
      routes: ['/app/tasks'],
      metric: 'header.requiredMissing',
      values: [null],
      delta: null,
    });
  });

  it('never passes an empty or unrendered app capture off as parity', () => {
    // No app screens at all is genuinely out of scope (marketing-only PR).
    expect(compareShellGeometry([])).toEqual({
      ok: true,
      parity: 'not-applicable',
      drift: [],
      coverage: {},
    });
    // App routes requested but none captured is unproven, not a pass.
    expect(
      parityVerdict({ coverage: {}, appScope: { requested: 2, captured: 0 } })
    ).toBe('unproven');

    // Every required landmark null on a populated route is drift, not parity.
    const source = screen('/app/tasks');
    const allNull = {
      ...source,
      boxes: {
        sidebar: null,
        header: null,
        title: null,
        content: null,
        primaryAction: null,
      },
      titleBaseline: null,
    };
    const result = compareShellGeometry([
      { ...allNull, route: '/app/chat' },
      allNull,
    ]);
    expect(result.ok).toBe(false);
    expect(result.parity).toBe('unproven');
    expect(
      result.drift.filter(entry => entry.metric.endsWith('.requiredMissing'))
    ).toHaveLength(8);
  });

  it('keeps viewports independent and checks the grid on single-screen captures', () => {
    const desktop = screen('/app/chat');
    const mobile = { ...screen('/app/chat', 56), viewport: 'mobile' };
    mobile.boxes.sidebar = null;
    mobile.boxes.title.x = 17;
    expect(compareShellGeometry([mobile, desktop])).toEqual({
      ok: false,
      parity: 'unproven',
      drift: [
        {
          viewport: 'mobile',
          routes: ['/app/chat'],
          metric: 'title.leftGrid',
          values: [17],
          delta: 1,
        },
      ],
      coverage: {
        desktop: { captured: 1, populated: 1, status: 'insufficient' },
        mobile: { captured: 1, populated: 1, status: 'insufficient' },
      },
    });
  });
});

describe('shell geometry ratchet gate (JOV-16595)', () => {
  const zeroFloors = () => ({
    floors: {
      ...zeroFloors.floors,
    },
  });
  zeroFloors.floors = {
    'content.leftGrid': 0,
    'content.requiredMissing': null,
    'header.leftGrid': 0,
    'header.requiredMissing': null,
    'primaryAction.leftGrid': 0,
    'sidebar.leftGrid': 0,
    'sidebar.requiredMissing': null,
    'title.leftGrid': 0,
    'title.requiredMissing': null,
    contentLeft: 0,
    headerHeight: 0,
    sidebarWidth: 0,
    titleBaseline: 0,
    largeTitleBaseline: 0,
    'coverage.desktop': null,
    'coverage.mobile': null,
  };
  const report = screens => ({
    schema: 'jovie.shell-geometry/v1',
    enforcement: 'ratchet',
    ...compareShellGeometry(screens),
  });

  const phone = (route, baseline = 28) => ({
    ...screen(route, 44),
    viewport: 'mobile',
    titleBaseline: baseline,
  });
  const large = (route, baseline) => ({
    ...phone(route, null),
    largeTitleBaseline: baseline,
  });
  const checkTitles = (...screens) =>
    evaluateShellGeometry({ report: report(screens), baseline: zeroFloors() });

  it('keeps an unmarked low title in the bar comparison', () => {
    expect(
      checkTitles(phone('/app/chat'), phone('/app/settings', 86)).failures
    ).toEqual(['titleBaseline: 1 drift finding(s) > floor 0']);
  });

  it('rejects a misplaced unmarked title when the only peer is large', () => {
    expect(
      checkTitles(phone('/app/chat', 86), large('/app/settings', 86)).ok
    ).toBe(false);
  });

  it('rejects a marked desktop title even at the normal baseline', () => {
    expect(
      checkTitles(screen('/app/chat', 44), {
        ...large('/app/settings', 28),
        viewport: 'desktop',
      }).failures
    ).toEqual(['largeTitleBaseline: 1 drift finding(s) > floor 0']);
  });

  it('compares large titles to each other with the same one-pixel tolerance', () => {
    const check = y =>
      checkTitles(phone('/app/chat'), large('/app/a', 86), large('/app/b', y));
    expect(check(87).ok).toBe(true);
    expect(check(88).failures).toEqual([
      'largeTitleBaseline: 1 drift finding(s) > floor 0',
    ]);
  });

  it('rejects an unreadable marked heading', () => {
    expect(
      checkTitles(phone('/app/chat'), large('/app/settings', null)).ok
    ).toBe(false);
  });

  it('fails a report whose 4px-taller fixture header exceeds the floor and passes the matching one', () => {
    const red = evaluateShellGeometry({
      report: report([screen('/app/chat'), screen('/app/tasks', 52)]),
      baseline: zeroFloors(),
    });
    expect(red.ok).toBe(false);
    expect(red.failures).toEqual([
      'headerHeight: 1 drift finding(s) > floor 0',
    ]);

    expect(
      evaluateShellGeometry({
        report: report([screen('/app/chat'), screen('/app/tasks')]),
        baseline: zeroFloors(),
      }).ok
    ).toBe(true);
  });

  it('keeps advisory floors non-blocking but never passes them off as parity', () => {
    const baseline = zeroFloors();
    baseline.floors['header.requiredMissing'] = null;
    const source = screen('/app/tasks');
    const missingHeader = {
      ...source,
      boxes: { ...source.boxes, header: null },
    };
    const result = evaluateShellGeometry({
      report: report([screen('/app/chat'), missingHeader]),
      baseline,
    });
    expect(result.ok).toBe(true);
    expect(result.counts).toEqual({
      'header.requiredMissing': 1,
      'coverage.desktop': 1,
    });
    expect(
      result.notices.some(notice =>
        notice.includes('header.requiredMissing: 1 advisory')
      )
    ).toBe(true);
  });

  it('fails closed on malformed, stale, or unbaselined reports', () => {
    expect(
      evaluateShellGeometry({ report: null, baseline: zeroFloors() }).ok
    ).toBe(false);

    const stale = report([screen('/app/chat')]);
    stale.enforcement = 'report-only';
    expect(
      evaluateShellGeometry({ report: stale, baseline: zeroFloors() }).ok
    ).toBe(false);

    const unbaselined = report([screen('/app/chat')]);
    unbaselined.drift.push({
      viewport: 'desktop',
      routes: ['/app/chat'],
      metric: 'mysteryMetric',
      values: [1],
      delta: 1,
    });
    const result = evaluateShellGeometry({
      report: unbaselined,
      baseline: zeroFloors(),
    });
    expect(result.ok).toBe(false);
    expect(result.failures[0]).toContain('mysteryMetric');
  });

  it('lowers floors on update and refuses to raise without a justification', () => {
    const floors = zeroFloors().floors;
    floors.headerHeight = 2;

    const shrunk = nextFloors({
      counts: { headerHeight: 1, sidebarWidth: 0 },
      floors,
    });
    expect(shrunk.lowered).toEqual(['headerHeight 2 -> 1']);
    expect(shrunk.floors.headerHeight).toBe(1);

    const refused = nextFloors({ counts: { headerHeight: 4 }, floors });
    expect(refused.raised).toEqual([]);
    expect(refused.refused).toEqual(['headerHeight 2 -> 4']);
    expect(refused.floors.headerHeight).toBe(2);

    const raised = nextFloors({
      counts: { headerHeight: 4 },
      floors,
      allowRaise: true,
    });
    expect(raised.raised).toEqual(['headerHeight 2 -> 4']);
    expect(raised.floors.headerHeight).toBe(4);
  });

  it('round-trips a ratchet-enforced capture report through the gate', async () => {
    const outDir = await mkdtemp(join(tmpdir(), 'shell-geometry-'));
    try {
      await writeShellGeometry({
        outDir,
        exactHead: 'a'.repeat(40),
        browserVersion: 'test',
        viewports: {},
        captures: [
          {
            status: 'captured',
            route: '/app/chat',
            viewport: 'desktop',
            shellGeometry: screen('/app/chat'),
          },
          {
            status: 'captured',
            route: '/app/tasks',
            viewport: 'desktop',
            shellGeometry: screen('/app/tasks', 52),
          },
        ],
      });
      const written = JSON.parse(
        await readFile(join(outDir, 'shell-geometry.json'), 'utf8')
      );
      expect(written.enforcement).toBe('ratchet');
      expect(written.parity).toBe('measured');
      expect(written.appScope).toEqual({ requested: 2, captured: 2 });
      expect(written.drift).toHaveLength(1);
      expect(written.coverage).toEqual({
        desktop: { captured: 2, populated: 2, status: 'compared' },
      });
      expect(
        evaluateShellGeometry({ report: written, baseline: zeroFloors() }).ok
      ).toBe(false);
    } finally {
      await rm(outDir, { recursive: true, force: true });
    }
  });

  it('runShellGeometryGate enforces the checked-in baseline end to end', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'shell-geometry-gate-'));
    try {
      const red = {
        schema: 'jovie.shell-geometry/v1',
        enforcement: 'ratchet',
        ...compareShellGeometry([
          screen('/app/chat'),
          screen('/app/tasks', 52),
        ]),
      };
      await writeFile(join(dir, 'red.json'), JSON.stringify(red));
      const gate = runShellGeometryGate({
        reportPath: join(dir, 'red.json'),
        baselinePath: join(dir, 'baseline.json'),
      });
      expect(gate.ok).toBe(false);
      expect(gate.failures[0]).toContain('baseline scripts/invariants');

      const floors = zeroFloors();
      await writeFile(join(dir, 'baseline.json'), JSON.stringify(floors));
      const enforced = runShellGeometryGate({
        reportPath: join(dir, 'red.json'),
        baselinePath: join(dir, 'baseline.json'),
      });
      expect(enforced.ok).toBe(false);
      expect(enforced.failures).toEqual([
        'headerHeight: 1 drift finding(s) > floor 0',
      ]);

      await writeFile(
        join(dir, 'green.json'),
        JSON.stringify({
          ...red,
          drift: [],
        })
      );
      expect(
        runShellGeometryGate({
          reportPath: join(dir, 'green.json'),
          baselinePath: join(dir, 'baseline.json'),
        }).ok
      ).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('fails closed when app routes were requested but none were captured', () => {
    const result = evaluateShellGeometry({
      report: {
        schema: 'jovie.shell-geometry/v1',
        enforcement: 'ratchet',
        drift: [],
        coverage: {},
        appScope: { requested: 1, captured: 0 },
      },
      baseline: zeroFloors(),
    });
    expect(result.ok).toBe(false);
    expect(result.failures).toEqual([
      '1 app route(s) requested but no app screen was captured',
    ]);
  });

  it('the capture enforces the ratchet after writing the report', () => {
    const capture = readFileSync(
      '.github/scripts/pr-visual-review-capture.mjs',
      'utf8'
    );
    const ratchet = readFileSync(
      '.github/scripts/pr-visual-capture-geometry-ratchet.mjs',
      'utf8'
    );
    expect(capture).toContain('enforceShellGeometryRatchet');
    expect(ratchet).toContain('runShellGeometryGate');
    expect(ratchet).toContain('Shell geometry ratchet holds (JOV-16595).');
    expect(ratchet).toContain('drifts beyond the JOV-16595 baseline');
  });
});
