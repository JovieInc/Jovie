import { act, renderHook } from '@testing-library/react';
import {
  type ComponentType,
  lazy,
  Suspense,
  useSyncExternalStore,
} from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  JovieAuthUserSeed,
  JovieAuthValuesProvider,
  useAuthSafe,
  useUserSafe,
} from '@/hooks/useJovieAuth';

const { useSessionMock } = vi.hoisted(() => ({ useSessionMock: vi.fn() }));

vi.mock('better-auth/react', () => ({
  createAuthClient: vi.fn(() => ({ useSession: useSessionMock })),
}));

describe('session result before the page has hydrated (JOV-18065)', () => {
  const account = { id: 'ba_a', email: 'a@example.com', name: 'Account A' };
  const settled = (id: string) => ({
    data: {
      user: { id, email: `${id}@example.com`, name: id },
      session: { id: `live-${id}`, userId: id },
    },
    isPending: false,
  });
  const pending = { data: null, isPending: true };
  const signedOut = { data: null, isPending: false };
  let root: Root | undefined;
  let container: HTMLElement;
  const serverUserId = Promise.resolve('ba_a');

  function Page() {
    const { userId, sessionId, isLoaded } = useAuthSafe();
    const { user } = useUserSafe();
    return (
      <main>
        Page for {user?.id ?? 'nobody'}
        <output>{`${isLoaded}:${userId}:${sessionId}`}</output>
      </main>
    );
  }

  function tree(Content: ComponentType) {
    return (
      <JovieAuthValuesProvider serverUserId={serverUserId}>
        <div>
          <Suspense fallback={<p>Loading your workspace…</p>}>
            <JovieAuthUserSeed user={account}>
              <Content />
            </JovieAuthUserSeed>
          </Suspense>
        </div>
      </JovieAuthValuesProvider>
    );
  }

  async function hydrateWithPageCodeInFlight() {
    let session: unknown = pending;
    const listeners = new Set<() => void>();
    const subscribe = (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    };
    const read = () => session;
    useSessionMock.mockImplementation(() =>
      useSyncExternalStore(subscribe, read, read)
    );
    container = document.createElement('div');
    container.innerHTML = renderToString(tree(Page));
    const code = Promise.withResolvers<{ default: typeof Page }>();
    const PendingPage = lazy(() => code.promise);
    await act(async () => {
      root = hydrateRoot(container, tree(PendingPage));
    });
    expect(container.textContent).toContain('Page for ba_a');
    return {
      settle: (result: unknown) =>
        act(async () => {
          session = result;
          for (const listener of listeners) listener();
        }),
      finishLoading: () =>
        act(async () => {
          code.resolve({ default: Page });
        }),
    };
  }

  afterEach(async () => {
    await act(async () => root?.unmount());
    root = undefined;
    useSessionMock.mockReset();
  });

  it('keeps the page up when the session confirms its user', async () => {
    const page = await hydrateWithPageCodeInFlight();
    const serverRendered = container.querySelector('main');

    await page.settle(settled('ba_a'));
    expect(container.textContent).not.toContain('Loading your workspace');
    expect(container.textContent).toContain('Page for ba_a');

    await page.finishLoading();
    expect(container.querySelector('main')).toBe(serverRendered);
    expect(container.querySelector('output')?.textContent).toBe(
      'true:ba_a:live-ba_a'
    );
  });

  it.each([
    ['signed out or expired', signedOut, 'Page for nobody', 'true:null:null'],
    [
      'another account',
      settled('ba_b'),
      'Page for ba_b',
      'true:ba_b:live-ba_b',
    ],
  ])(
    'removes the page at once when the session is %s',
    async (_case, result, text, auth) => {
      const page = await hydrateWithPageCodeInFlight();

      await page.settle(result);
      expect(
        [...container.querySelectorAll('main')].filter(
          node => node.style.display !== 'none'
        )
      ).toHaveLength(0);

      await page.finishLoading();
      expect(container.textContent).toContain(text);
      expect(container.textContent).not.toContain('Page for ba_a');
      expect(container.querySelector('output')?.textContent).toBe(auth);
    }
  );

  it.each([
    ['signed out or expired', signedOut, 'Page for nobody'],
    ['another account', settled('ba_b'), 'Page for ba_b'],
  ])(
    'lets %s win over a confirmation still waiting to publish',
    async (_case, result, text) => {
      const page = await hydrateWithPageCodeInFlight();
      await page.settle(settled('ba_a'));

      await page.settle(result);
      expect(
        [...container.querySelectorAll('main')].filter(
          node => node.style.display !== 'none'
        )
      ).toHaveLength(0);

      await page.finishLoading();
      expect(container.textContent).toContain(text);
      expect(container.textContent).not.toContain('Page for ba_a');
    }
  );

  it('never steps back when the server user id arrives after the session', async () => {
    const id = Promise.withResolvers<string | null>();
    useSessionMock.mockReturnValue(pending);
    const seen: Array<string | null> = [];
    const { rerender } = renderHook(
      () => {
        seen.push(useAuthSafe().sessionId);
      },
      {
        wrapper: ({ children }) => (
          <JovieAuthValuesProvider serverUserId={id.promise}>
            {children}
          </JovieAuthValuesProvider>
        ),
      }
    );
    useSessionMock.mockReturnValue(settled('ba_a'));
    rerender();
    await act(async () => id.resolve('ba_a'));
    expect(seen.slice(seen.indexOf('live-ba_a'))).not.toContain(null);
  });

  it('publishes later sign-outs and account switches in the same render', () => {
    useSessionMock.mockReturnValue(settled('ba_a'));
    const seen: Array<string | null> = [];
    const { rerender } = renderHook(
      () => {
        seen.push(useAuthSafe().userId);
      },
      {
        wrapper: ({ children }) => (
          <JovieAuthValuesProvider serverUserId={serverUserId}>
            {children}
          </JovieAuthValuesProvider>
        ),
      }
    );
    for (const [result, expected] of [
      [settled('ba_b'), 'ba_b'],
      [signedOut, null],
      [settled('ba_a'), 'ba_a'],
    ] as const) {
      seen.length = 0;
      useSessionMock.mockReturnValue(result);
      rerender();
      expect(new Set(seen)).toEqual(new Set([expected]));
    }
  });
});
