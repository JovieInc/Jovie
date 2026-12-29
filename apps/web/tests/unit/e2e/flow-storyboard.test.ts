// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { approvedFlow, diffFlow } from '../../../scripts/flow-storyboard.mts';
import { detectScreen } from '../../e2e/helpers/flow-storyboard';

afterEach(() => {
  document.body.replaceChildren();
});

function screen(markup: string) {
  document.body.innerHTML = markup;
  for (const element of document.querySelectorAll('*')) {
    element.checkVisibility = () => !element.closest('[hidden]');
  }
  return detectScreen();
}

const shell =
  '<div data-auth-shell-mode="sign-up" data-auth-shell-hydrated="true"></div>';
const banner =
  '<div role="alert"><p>Something went wrong with sign-up. Please try again.</p></div>';
const chat = '<textarea aria-label="Chat message input"></textarea>';
const who =
  '<section data-testid="onboarding-who-step"><input data-onboarding-who-input></section>';
const row =
  '<div data-shell-release-row data-release-id="fixture">New single</div>';

it('recognizes the visible recovery banner beside hydrated signup only', () => {
  expect(screen(banner + shell)).toBe('recovery');
  expect(screen(shell)).toBe('auth');
  expect(screen(banner.replace('sign-up', 'billing') + shell)).toBe('auth');
  expect(screen(banner.replace('role=', 'hidden role=') + shell)).toBe('auth');
  expect(screen(banner + shell.replace('sign-up', 'sign-in'))).toBe('auth');
  expect(screen(banner + shell.replace('true', 'false'))).toBe('unknown');
});

it('requires imported rows even with a chat panel or create action', () => {
  expect(screen(chat + row)).toBe('releases');
  expect(screen('<div data-testid="release-open-42">Single</div>')).toBe(
    'releases'
  );
  expect(
    screen('<button data-testid="new-release-header-trigger">New</button>')
  ).toBe('unknown');
  expect(screen('<section hidden>' + row + '</section>')).toBe('unknown');
});

it('requires Who are you on both new profiles and flags the old composer', () => {
  expect(screen(who)).toBe('who');
  expect(
    diffFlow(
      approvedFlow.map(frame =>
        frame.id.startsWith('new-empty')
          ? { ...frame, screen: screen(who) }
          : frame
      )
    )
  ).toEqual([]);
  expect(
    diffFlow(
      approvedFlow.map(frame =>
        frame.id.startsWith('new-empty')
          ? { ...frame, screen: screen(chat) }
          : frame
      )
    )
  ).toEqual([
    { id: 'new-empty', kind: 'stale', known: false },
    { id: 'new-empty-mobile', kind: 'stale', known: false },
  ]);
});
