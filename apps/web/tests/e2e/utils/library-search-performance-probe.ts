import { expect, type Page, type Request } from '@playwright/test';
import { percentile } from '@/scripts/performance-interaction-report';

const GRID = '[data-testid="library-content-frame"]';
const ROW = `${GRID} tbody tr[data-index]`;
const COUNT = '[data-testid="library-toolbar-count"]';
const SEARCH = 'input[aria-label="Search Work"]';
const QUERY = 'orbitx';
const FRAMES = 45;
const NETWORK_QUIET_MS = 500;

type Shift = PerformanceEntry & { value: number; hadRecentInput: boolean };

type SearchProbe = {
  result?: {
    usableRowsMs: number;
    inputPaintMs: number;
    cls: number;
    clsIncludingRecentInput: number;
  };
};

type ProbeWindow = Window & { librarySearchProbe?: SearchProbe };

function captureRequests(page: Page) {
  const context = page.context();
  const inFlight = new Set<Request>();
  const requests = new Map<Request, number | null>();
  const sizes: Promise<void>[] = [];
  let armed = false;
  let lastActivity = Date.now();

  context.on('request', request => {
    const url = new URL(request.url());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
    lastActivity = Date.now();
    inFlight.add(request);
    if (armed) requests.set(request, null);
  });
  context.on('requestfinished', request => {
    lastActivity = Date.now();
    inFlight.delete(request);
    if (requests.has(request)) {
      sizes.push(
        request.sizes().then(
          size => {
            requests.set(request, size.responseBodySize);
          },
          () => {}
        )
      );
    }
  });
  context.on('requestfailed', request => {
    lastActivity = Date.now();
    inFlight.delete(request);
  });

  return {
    async settle() {
      const started = Date.now();
      await expect
        .poll(
          () => ({
            quiet:
              Date.now() - Math.max(started, lastActivity) >= NETWORK_QUIET_MS,
            pending: [...inFlight].map(
              request =>
                `${request.method()} ${new URL(request.url()).pathname}`
            ),
          }),
          {
            timeout: 45_000,
            intervals: [100, 250, 500],
            message: 'Library traffic must settle outside the timed search',
          }
        )
        .toEqual({ quiet: true, pending: [] });
    },
    arm() {
      requests.clear();
      sizes.length = 0;
      armed = true;
    },
    async finish() {
      armed = false;
      await Promise.all(sizes);
      return Array.from(requests, ([request, responseBodyBytes]) => {
        const url = new URL(request.url());
        const kind = request.resourceType();
        const method = request.method();
        const incidental =
          url.origin === new URL(page.url()).origin &&
          url.pathname === '/images/changelog/sidebar-announcement.webp' &&
          !url.search &&
          kind === 'image' &&
          method === 'GET';
        return {
          path: url.pathname,
          method,
          kind,
          responseBodyBytes,
          incidental,
        };
      });
    },
  };
}

export async function openLibrarySearch(page: Page, origin: string) {
  const network = captureRequests(page);
  const response = await page.goto(`${origin}/app/library?mode=table`, {
    waitUntil: 'load',
  });
  expect(
    response?.ok(),
    'Authenticated Library route must return HTTP success'
  ).toBe(true);
  expect(new URL(page.url()).pathname).toBe('/app/library');
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  return network;
}

async function armSearch(page: Page, expectedCount: string) {
  await page.evaluate(
    ({ search, row, count, expectedCount, query }) => {
      const field = document.querySelector<HTMLInputElement>(search);
      if (!field || !document.querySelector(row))
        throw new Error('Unfiltered Library is not rendered');
      const probe: SearchProbe = {};
      (window as ProbeWindow).librarySearchProbe = probe;
      const shifts: Shift[] = [];
      const collect = (entries: PerformanceEntry[]) =>
        shifts.push(...(entries as Shift[]));
      const observer = new PerformanceObserver(list =>
        collect(list.getEntries())
      );
      observer.observe({ type: 'layout-shift' });
      const cls = (entries: Shift[]) => {
        let max = 0;
        let score = 0;
        let first = Number.NEGATIVE_INFINITY;
        let last = first;
        for (const entry of entries) {
          const time = entry.startTime;
          if (time - last > 1000 || time - first > 5000) {
            score = 0;
            first = time;
          }
          score += entry.value;
          max = Math.max(max, score);
          last = time;
        }
        return max;
      };
      const paint = (callback: FrameRequestCallback) =>
        requestAnimationFrame(() => requestAnimationFrame(callback));
      const visible = (element: HTMLElement) => {
        const rect = element.getBoundingClientRect();
        return (
          rect.height > 0 &&
          rect.width > 0 &&
          rect.bottom > 0 &&
          rect.right > 0 &&
          rect.top < innerHeight &&
          rect.left < innerWidth &&
          getComputedStyle(element).visibility === 'visible'
        );
      };
      const matchedRows = () => {
        if (
          document.querySelector(count)?.textContent?.trim() !== expectedCount
        )
          return false;
        const rows = [...document.querySelectorAll<HTMLElement>(row)];
        const visibleRows = rows.filter(visible);
        return (
          visibleRows.length >= 2 &&
          visibleRows.every(item =>
            item.innerText.toLowerCase().includes(query)
          ) &&
          visibleRows.some(item =>
            [...item.querySelectorAll<HTMLElement>('a[href],button')].some(
              action => {
                if (
                  action.matches(':disabled,[aria-disabled="true"]') ||
                  !visible(action)
                )
                  return false;
                const rect = action.getBoundingClientRect();
                return action.contains(
                  document.elementFromPoint(
                    rect.x + rect.width / 2,
                    rect.y + rect.height / 2
                  )
                );
              }
            )
          )
        );
      };
      field.addEventListener(
        'input',
        event => {
          if (!event.isTrusted) return;
          const start = event.timeStamp;
          let inputPaintMs: number | undefined;
          paint(() => {
            inputPaintMs = performance.now() - start;
          });
          const ready = () => {
            if (performance.now() - start > 10_000) {
              observer.disconnect();
              return;
            }
            if (!matchedRows()) {
              requestAnimationFrame(ready);
              return;
            }
            paint(() => {
              if (!matchedRows() || inputPaintMs === undefined) {
                requestAnimationFrame(ready);
                return;
              }
              const end = performance.now();
              collect(observer.takeRecords());
              observer.disconnect();
              const entries = shifts.filter(
                entry => entry.startTime >= start && entry.startTime <= end
              );
              probe.result = {
                usableRowsMs: end - start,
                inputPaintMs,
                cls: cls(entries.filter(entry => !entry.hadRecentInput)),
                clsIncludingRecentInput: cls(entries),
              };
            });
          };
          requestAnimationFrame(ready);
        },
        { once: true }
      );
    },
    { search: SEARCH, row: ROW, count: COUNT, expectedCount, query: QUERY }
  );
}

async function sampleScroll(page: Page) {
  return page.evaluate(
    ({ row, frameCount }) => {
      const first = document.querySelector<HTMLElement>(row);
      let scroller = first?.parentElement;
      while (
        scroller &&
        !(
          scroller.scrollHeight - scroller.clientHeight > 40 &&
          /auto|scroll/.test(getComputedStyle(scroller).overflowY)
        )
      ) {
        scroller = scroller.parentElement;
      }
      if (!first || !scroller)
        throw new Error('Unfiltered Library grid has no scrollable rows');
      const el = scroller;
      const stepPx = Math.min(36, (el.scrollHeight - el.clientHeight) / 28);
      el.scrollTop = 0;
      const startTop = first.getBoundingClientRect().top;
      const startIndex = first.dataset.index;
      return new Promise<{
        frames: number[];
        distancePx: number;
        rowsMoved: boolean;
      }>(resolve => {
        const frames: number[] = [];
        let previous: number | undefined;
        let distancePx = 0;
        let rowsMoved = false;
        function step(time: number) {
          if (previous !== undefined) frames.push(time - previous);
          previous = time;
          distancePx = Math.max(distancePx, el.scrollTop);
          if (frames.length === 27) {
            const current = document.querySelector<HTMLElement>(row);
            rowsMoved =
              !!current &&
              (current.dataset.index !== startIndex ||
                Math.abs(current.getBoundingClientRect().top - startTop) > 2);
          }
          el.scrollTop += frames.length < 29 ? stepPx : -stepPx;
          if (frames.length < frameCount) requestAnimationFrame(step);
          else {
            el.scrollTop = 0;
            resolve({ frames, distancePx, rowsMoved });
          }
        }
        requestAnimationFrame(step);
      });
    },
    { row: ROW, frameCount: FRAMES }
  );
}

export async function sampleLibrarySearch(
  page: Page,
  network: Awaited<ReturnType<typeof openLibrarySearch>>,
  rows: number
) {
  const count = page.locator(COUNT);
  const search = page.locator(SEARCH);
  const fullCount = `${rows} visible`;
  const matchedCount = `${rows / 2} of ${rows} visible`;
  await expect(count).toHaveText(fullCount);
  await expect(search).toBeEditable();
  await expect(search).toHaveValue('');
  const firstRow = page.locator(ROW).first();
  await expect(firstRow).toBeVisible();
  const rowHeightPx = await firstRow.evaluate(
    row => row.getBoundingClientRect().height
  );
  await search.focus();
  await network.settle();
  await armSearch(page, matchedCount);

  network.arm();
  await page.keyboard.insertText(QUERY);
  const handle = await page.waitForFunction(
    () => (window as ProbeWindow).librarySearchProbe?.result,
    undefined,
    { timeout: 12_000 }
  );
  const searchMetrics = await handle.jsonValue();
  await handle.dispose();
  await network.settle();
  const traffic = await network.finish();
  const attributed = traffic.filter(request => !request.incidental);
  const queryRequests = attributed.length;
  const queryBytes = attributed.some(
    request => request.responseBodyBytes === null
  )
    ? null
    : attributed.reduce(
        (bytes, request) => bytes + (request.responseBodyBytes ?? 0),
        0
      );
  expect({ queryRequests, queryBytes }, JSON.stringify(attributed)).toEqual({
    queryRequests: 0,
    queryBytes: 0,
  });
  await expect(count).toHaveText(matchedCount);
  await search.fill('');
  await expect(search).toHaveValue('');
  await expect(count).toHaveText(fullCount);
  await page.evaluate(
    () =>
      new Promise<void>(resolve =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            requestIdleCallback(() => resolve(), { timeout: 250 })
          )
        )
      )
  );
  const scroll = await sampleScroll(page);
  expect(
    scroll.distancePx,
    'Unfiltered grid must scroll more than 40 pixels'
  ).toBeGreaterThan(40);
  expect(
    scroll.rowsMoved,
    'Unfiltered grid rows must move with the scroll container'
  ).toBe(true);
  expect(scroll.frames).toHaveLength(FRAMES);
  const scrollFrameMs = percentile(scroll.frames, 95);
  if (!searchMetrics || scrollFrameMs === null)
    throw new Error('Incomplete Library timing sample');
  return {
    ...searchMetrics,
    rowHeightPx,
    scrollFrameMs,
    scroll,
    traffic,
    queryRequests,
    queryBytes,
  };
}
