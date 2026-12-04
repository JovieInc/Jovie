import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { waitForStableGeometry } from './helpers/golden-path-geometry';
import { observeHomeNavigation } from './helpers/golden-path-home-navigation';
import {
  measureHomeGreetingCenter,
  openHomeWelcome,
} from './helpers/golden-path-home-welcome';

// Navigation/fixture timing only; real Home/auth coverage stays in golden-path.
test('reads the interactive composer while an image is still loading', async ({
  page,
}) => {
  test.setTimeout(10_000);
  let releaseImage = () => {};
  const imageReady = new Promise<void>(resolve => {
    releaseImage = resolve;
  });
  await page.route('**/slow-welcome-image', async route => {
    await imageReady;
    await route.abort();
  });
  await page.route('**/app/chat', route =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><html><body>
        <h2 data-testid="chat-empty-state-greeting-text">Welcome</h2>
        <div data-testid="chat-composer-surface">
          <input aria-label="Chat message input" style="width: 40px">
        </div>
        <img src="/slow-welcome-image" alt="">
        <script>
          globalThis.setTimeout(() => {
            const composer = document.querySelector('[data-testid="chat-composer-surface"]');
            composer.querySelector('input').style.width = '200px';
            composer.setAttribute('data-interactive-ready', 'true');
          }, 1000);
        </script>
      </body></html>`,
    })
  );
  try {
    const welcome = await openHomeWelcome(page);
    expect(welcome.initialGreeting).toBe('Welcome');
    expect(welcome.before?.width).toBeGreaterThan(150);
    expect(welcome.before?.height).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.readyState)).toBe('interactive');
  } finally {
    releaseImage();
  }
});

test('measures a centered Home greeting and detects a displaced greeting', async ({
  page,
}) => {
  await page.setContent(`<main data-testid="chat-empty-state-above-scroll"
      style="display:grid; place-items:center; height:400px; padding:20px 0 40px">
    <h2 data-testid="chat-empty-state-greeting-region">Welcome</h2>
  </main>`);
  expect(await measureHomeGreetingCenter(page)).toEqual({
    delta: 0,
    tolerance: 8,
  });

  await page
    .getByTestId('chat-empty-state-greeting-region')
    .evaluate(element => {
      element.style.transform = 'translateY(100px)';
    });
  expect(await measureHomeGreetingCenter(page)).toEqual({
    delta: 100,
    tolerance: 8,
  });
});

test('reports only safe structural state when Home loses the mounted composer', async ({
  page,
}) => {
  const composer = '[data-testid="chat-composer-surface"]';
  await page.route('**/app/chat', route =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<main data-testid="app-shell-scroll">
        <div data-testid="chat-workspace">
          <div data-testid="chat-composer-surface" data-interactive-ready="true">
            <textarea>private-composer-text</textarea>
          </div>
        </div>
      </main>`,
    })
  );
  await page.goto('/app/chat');
  const previous = await waitForStableGeometry(page, composer, {
    stage: 'initial',
  });

  await page.evaluate(() => {
    globalThis.history.replaceState(
      null,
      '',
      '/app/chat/private-thread-id?auth=private-query#private-fragment'
    );
    const workspace = document.querySelector('[data-testid="chat-workspace"]');
    workspace?.replaceChildren();
    const loading = document.createElement('div');
    loading.setAttribute('data-testid', 'chat-loading-conversation-skeleton');
    loading.textContent = 'private-fallback-text';
    workspace?.append(loading);
  });

  const error = await waitForStableGeometry(page, composer, {
    stage: 'after-idle',
    previous,
    timeout: 300,
  }).then(
    () => '',
    failure => String(failure)
  );
  expect(error).toContain('0/12 consecutive stable frames');
  expect(error).not.toMatch(
    /private-(?:composer|thread|query|fragment|fallback)/
  );
  const boundary = '\nHome geometry context: ';
  expect(error).toContain(boundary);
  const [details] = error
    .slice(error.lastIndexOf(boundary) + boundary.length)
    .split('\n');
  const context = JSON.parse(details);
  expect(context).toMatchObject({
    stage: 'after-idle',
    previous: {
      stage: 'initial',
      state: { route: 'chat', interactiveComposer: true },
    },
    firstSample: { route: 'chat-thread', composer: false },
    firstMissing: {
      route: 'chat-thread',
      composer: false,
      conversationLoading: true,
    },
    final: { shell: true, workspace: true, conversationLoading: true },
  });
});

test('distinguishes a same-document dashboard transition from a new page', async ({
  page,
}) => {
  const composer = '[data-testid="chat-composer-surface"]';
  await page.route('**/app/chat', route =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<main data-testid="app-shell-scroll">
        <div data-testid="chat-workspace">
          <div data-testid="chat-composer-surface" data-interactive-ready="true"></div>
        </div>
      </main>`,
    })
  );
  await page.goto('/app/chat');
  const previous = await waitForStableGeometry(page, composer, {
    stage: 'after-style-restore',
  });

  await page.evaluate(() => {
    globalThis.history.replaceState(null, '', '/app?view=private-view');
    document.querySelector('[data-testid="chat-workspace"]')?.remove();
  });

  const error = await waitForStableGeometry(page, composer, {
    stage: 'after-idle',
    previous,
    timeout: 300,
  }).then(
    () => '',
    failure => String(failure)
  );
  expect(error).not.toContain('private-view');
  const boundary = '\nHome geometry context: ';
  expect(error).toContain(boundary);
  const [details] = error
    .slice(error.lastIndexOf(boundary) + boundary.length)
    .split('\n');
  expect(JSON.parse(details)).toMatchObject({
    previous: {
      state: { route: 'chat', documentRoute: 'chat', shell: true },
    },
    firstMissing: {
      route: 'dashboard',
      documentRoute: 'chat',
      documentNavigation: 'navigate',
      shell: true,
      workspace: false,
    },
  });
});

test('records an actual start Flight redirect separately from prefetches', async ({
  page,
}, testInfo) => {
  await page.route(
    url => ['/app', '/app/chat', '/start', '/seed'].includes(url.pathname),
    route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.searchParams.get('trace') === 'actual-start') {
        return route.fulfill({
          contentType: 'text/x-component',
          headers: { 'x-nextjs-redirect': '/app?trace=private-redirect' },
        });
      }
      if (request.method() === 'POST') {
        return route.fulfill({
          headers: { 'x-action-redirect': '/app?trace=private-action;replace' },
        });
      }
      return route.fulfill({ body: '<p>private-body</p>' });
    }
  );
  await page.goto('/seed');
  const navigation = observeHomeNavigation(page);
  try {
    await page.goto('/app/chat?trace=private-document');
    await page.evaluate(async () => {
      await fetch('/start?trace=private-ordinary', {
        headers: { authorization: 'Bearer private-credential' },
      });
      await fetch('/start?trace=private-prefetch', {
        headers: { rsc: '1', 'next-router-prefetch': '1' },
      });
      await fetch('/app/chat?trace=private-segment', {
        headers: { rsc: '1', 'next-router-segment-prefetch': '/private-tree' },
      });
      await fetch('/start?trace=actual-start', {
        headers: { rsc: '1' },
      });
      await fetch('/app?trace=private-target', { headers: { rsc: '1' } });
      await fetch('/app/chat', {
        method: 'POST',
        headers: { accept: 'text/x-component', 'next-action': 'private-id' },
        body: 'private-action-body',
      });
    });

    const trace = navigation.snapshot();
    expect(trace).toEqual({
      omittedEvents: 0,
      events: [
        { event: 'request', route: 'chat', transport: 'document' },
        {
          event: 'response',
          route: 'chat',
          transport: 'document',
          status: 200,
        },
        { event: 'request', route: 'start', transport: 'prefetch' },
        {
          event: 'response',
          route: 'start',
          transport: 'prefetch',
          status: 200,
        },
        { event: 'request', route: 'chat', transport: 'prefetch' },
        {
          event: 'response',
          route: 'chat',
          transport: 'prefetch',
          status: 200,
        },
        { event: 'request', route: 'start', transport: 'flight' },
        {
          event: 'response',
          route: 'start',
          transport: 'flight',
          status: 200,
          redirectTo: 'dashboard',
        },
        { event: 'request', route: 'dashboard', transport: 'flight' },
        {
          event: 'response',
          route: 'dashboard',
          transport: 'flight',
          status: 200,
        },
        { event: 'request', route: 'chat', transport: 'server-action' },
        {
          event: 'response',
          route: 'chat',
          transport: 'server-action',
          status: 200,
          redirectTo: 'dashboard',
        },
      ],
    });
    await navigation.attachFailure(testInfo);
    const attachment = testInfo.attachments.find(
      item => item.name === 'home-navigation-provenance'
    );
    if (!attachment?.path)
      throw new Error('Missing Home navigation attachment');
    expect(attachment.contentType).toBe('application/json');
    const contents = await readFile(attachment.path, 'utf8');
    expect(JSON.parse(contents)).toEqual(trace);
    expect(contents).not.toMatch(/private-|actual-start/);

    navigation.beginViewport();
    await page.evaluate(async () => {
      for (let request = 0; request < 13; request += 1) {
        await fetch('/start', { headers: { rsc: '1' } });
      }
    });
    expect(navigation.snapshot().events).toHaveLength(24);
    expect(navigation.snapshot().omittedEvents).toBe(2);
  } finally {
    navigation.dispose();
  }
});
