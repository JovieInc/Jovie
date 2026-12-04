import { expect, test } from '@playwright/test';
import { waitForStableGeometry } from './helpers/golden-path-geometry';
import { openHomeWelcome } from './helpers/golden-path-home-welcome';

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
