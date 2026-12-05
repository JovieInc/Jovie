import type { Locator, Page } from '@playwright/test';
import { queryAllByRole } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  chatComposerInputLocator,
  filterCriticalErrors,
  isDestroyedExecutionContext,
  isExpectedError,
  isExpectedWarning,
  isTransientNavigationError,
  setupPageMonitoring,
  waitForAnyVisible,
} from '@/tests/e2e/utils/smoke-test-utils';

describe('smoke-test-utils', () => {
  describe('chatComposerInputLocator', () => {
    afterEach(() => {
      document.body.innerHTML = '';
    });

    function composerPage(): Page {
      const matchesByLocator = new Map<Locator, HTMLElement[]>();
      function locatorFor(matches: HTMLElement[]): Locator {
        const locator = {
          or: (other: Locator) =>
            locatorFor([...matches, ...(matchesByLocator.get(other) ?? [])]),
          first: () => locatorFor(matches.slice(0, 1)),
          count: async () => matches.length,
          getAttribute: async (name: string) =>
            matches[0]?.getAttribute(name) ?? null,
        } as Locator;
        matchesByLocator.set(locator, matches);
        return locator;
      }
      return {
        getByRole: (role, options) =>
          locatorFor(queryAllByRole(document.body, role, options)),
      } as Page;
    }

    it.each(['textbox', 'combobox'])(
      'finds the named composer in its %s state',
      async role => {
        document.body.innerHTML = `<input aria-label="Search" /><textarea id="chat-composer" aria-label="Chat Message Input" ${role === 'combobox' ? 'role="combobox" aria-expanded="true"' : ''}></textarea>`;
        const composer = chatComposerInputLocator(composerPage());
        expect(await composer.count()).toBe(1);
        expect(await composer.getAttribute('id')).toBe('chat-composer');
      }
    );

    it('does not substitute another input when the chat composer is missing', async () => {
      document.body.innerHTML =
        '<input aria-label="Search" /><textarea aria-label="Profile bio"></textarea>';
      expect(await chatComposerInputLocator(composerPage()).count()).toBe(0);
    });
  });

  describe('isExpectedError', () => {
    it('treats Clerk dev-key errors as expected noise', () => {
      expect(
        isExpectedError(
          'Clerk: Clerk has been loaded with development keys. Development instances have strict usage limits.'
        )
      ).toBe(true);

      expect(
        isExpectedError(
          'Clerk: The request to /v1/client/handshake failed because the dev browser is missing.'
        )
      ).toBe(true);
    });

    it('does not swallow generic publishable-key, cross-origin, or CORS failures', () => {
      expect(
        isExpectedError(
          'Publishable key is missing from the application bootstrap payload.'
        )
      ).toBe(false);

      expect(
        isExpectedError(
          'Cross-origin request blocked while loading https://example.com/script.js'
        )
      ).toBe(false);

      expect(
        isExpectedError(
          'Blocked by CORS policy: No Access-Control-Allow-Origin header is present.'
        )
      ).toBe(false);
    });

    it('treats Firefox fetch aborts like Chrome net::ERR_* noise', () => {
      expect(
        isExpectedError('NetworkError when attempting to fetch resource.')
      ).toBe(true);
      expect(isTransientNavigationError(new Error('NS_BINDING_ABORTED'))).toBe(
        true
      );
      expect(
        isExpectedError('TypeError: Failed to parse the profile payload')
      ).toBe(false);
    });
  });

  describe('isExpectedWarning', () => {
    it('treats known Clerk local-dev warnings as expected', () => {
      expect(
        isExpectedWarning(
          'Clerk: Clerk has been loaded with development keys. Development instances have strict usage limits.'
        )
      ).toBe(true);

      // clerk-js@6 preload warning may still appear in dev environments where the
      // proxy URL host differs from the FAPI CNAME that ultimately serves the script.
      expect(
        isExpectedWarning(
          "The resource https://distinct-giraffe-5.clerk.accounts.dev/npm/@clerk/clerk-js@6/dist/clerk.browser.js was preloaded using link preload but not used within a few seconds from the window's load event."
        )
      ).toBe(true);

      expect(
        isExpectedWarning(
          'Warning: Invalid hook call. Hooks can only be called inside of the body of a function component.'
        )
      ).toBe(true);

      expect(
        isExpectedWarning(
          'React Hook "useQuery" cannot be called conditionally.'
        )
      ).toBe(true);

      expect(
        isExpectedWarning('useContext is unavailable in this test renderer.')
      ).toBe(true);
    });

    it('keeps generic publishable-key and cross-origin warnings visible', () => {
      expect(
        isExpectedWarning(
          'Publishable key is missing from the application bootstrap payload.'
        )
      ).toBe(false);

      expect(
        isExpectedWarning(
          'A cross-origin script attempted to access a restricted frame.'
        )
      ).toBe(false);
    });
  });

  describe('isTransientNavigationError', () => {
    it('treats navigation timeouts and transient network failures as retryable', () => {
      expect(
        isTransientNavigationError(
          new Error('page.goto: Timeout 120000ms exceeded.')
        )
      ).toBe(true);

      expect(
        isTransientNavigationError(new Error('net::ERR_EMPTY_RESPONSE'))
      ).toBe(true);

      expect(
        isTransientNavigationError(
          new Error(
            'locator.click: Target page, context or browser has been closed'
          )
        )
      ).toBe(true);
    });

    it('does not treat assertion failures as transient navigation errors', () => {
      expect(
        isTransientNavigationError(
          new Error('expect(locator).toBeVisible() failed')
        )
      ).toBe(false);
    });

    it('does not treat a destroyed execution context as a page-health redirect', () => {
      const error = new Error(
        'page.evaluate: Execution context was destroyed, most likely because of a navigation'
      );
      expect(isDestroyedExecutionContext(error)).toBe(true);
      expect(isTransientNavigationError(error)).toBe(false);
    });
  });

  describe('filterCriticalErrors', () => {
    it('removes only the expected Clerk noise', () => {
      expect(
        filterCriticalErrors([
          'Clerk: Clerk has been loaded with development keys.',
          'Blocked by CORS policy: No Access-Control-Allow-Origin header is present.',
        ])
      ).toEqual([
        'Blocked by CORS policy: No Access-Control-Allow-Origin header is present.',
      ]);
    });
  });

  describe('waitForAnyVisible', () => {
    function stubPage(visible: boolean) {
      return {
        locator: () => ({
          first: () => ({ isVisible: () => Promise.resolve(visible) }),
        }),
        waitForTimeout: () => Promise.resolve(),
        evaluate: (fn: () => unknown) => Promise.resolve(fn()),
      } as unknown as Page;
    }

    it('returns the selector that became visible', async () => {
      await expect(
        waitForAnyVisible(stubPage(true), ['[data-testid="a"]'], {
          timeout: 50,
        })
      ).resolves.toBe('[data-testid="a"]');
    });

    it('throws with the rendered testids and URL when nothing appears', async () => {
      document.body.innerHTML =
        '<div data-testid="profile-compact-shell"></div><div data-testid="profile-header"></div>';

      await expect(
        waitForAnyVisible(
          stubPage(false),
          ['[data-testid="profile-primary-tab-about"]'],
          { timeout: 1, label: 'Desktop (1280) about' }
        )
      ).rejects.toThrow(
        /Desktop \(1280\) about: None of the expected selectors became visible: \[data-testid="profile-primary-tab-about"\]/
      );

      await expect(
        waitForAnyVisible(
          stubPage(false),
          ['[data-testid="profile-primary-tab-about"]'],
          { timeout: 1 }
        )
      ).rejects.toThrow(/testids=\[.*profile-compact-shell.*profile-header/);
    });
  });
  describe('setupPageMonitoring', () => {
    function monitoredPage() {
      const handlers: Record<string, (arg: unknown) => void> = {};
      const page = {
        on: (event: string, handler: (arg: unknown) => void) => {
          handlers[event] = handler;
        },
        off: () => {},
        url: () => 'http://127.0.0.1:3100/app/ov',
      } as unknown as Page;
      const emitConsole = (text: string, url: string) =>
        handlers.console?.({
          type: () => 'error',
          text: () => text,
          location: () => ({ url }),
        });
      return { page, emitConsole };
    }

    it('drops fail-closed 401/403 resources and names other failed resources', () => {
      const { page, emitConsole } = monitoredPage();
      const { getContext } = setupPageMonitoring(page);

      emitConsole(
        'Failed to load resource: the server responded with a status of 403 (Forbidden)',
        'http://127.0.0.1:3100/api/admin/leads'
      );
      emitConsole(
        'Failed to load resource: the server responded with a status of 404 (Not Found)',
        'http://127.0.0.1:3100/api/missing'
      );

      expect(getContext().criticalErrors).toEqual([
        'Failed to load resource: the server responded with a status of 404 (Not Found) [http://127.0.0.1:3100/api/missing]',
      ]);
    });
  });
});
