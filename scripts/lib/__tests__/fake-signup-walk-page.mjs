import { EventEmitter } from 'node:events';
import { vi } from 'vitest';

const SAVE_HEADING = 'Save your page';
const EMAIL_HEADING = 'What’s your email?';

/**
 * A fake sign-up page for the golden-path walk fixtures. The flow's steps are
 * a real little history — every interaction that advances a step pushes an
 * entry — so the browser's Back, Forward and reload behave the way the walk
 * expects (JOV-18766). Lookups that carry a step expectation resolve only on
 * that step, so a Back that lands in the wrong place fails the walk instead of
 * passing silently.
 *
 * @param {{
 *   origin: string,
 *   goto?: (target: string) => Promise<{ status: () => number } | undefined>,
 *   onFill?: (id: string, value: string) => void,
 *   backLeaves?: boolean,
 * }} options `backLeaves` simulates the pre-fix bug where the browser's Back
 *   at the email step dumps the visitor out of sign-up.
 */
export function fakeSignupWalkPage({
  origin,
  goto,
  onFill,
  backLeaves = false,
}) {
  const stack = [{ state: 'home', url: origin + '/' }];
  let top = 0;
  let handle = null;
  const current = () => stack[top];

  function push(entry) {
    stack.length = top + 1;
    stack.push(entry);
    top = stack.length - 1;
  }

  function transition(kind, arg) {
    if (kind === 'role' && arg?.name === 'Claim your profile')
      push({ state: 'who', url: origin + '/start' });
    else if (kind === 'role' && arg?.name === 'That’s Me')
      push({ state: 'address' });
    else if (kind === 'role' && arg?.name === 'Send Code')
      push({ state: 'otp' });
    else if (kind === 'testid' && arg === 'onboarding-who-use-link')
      push({ state: 'catalog' });
    else if (kind === 'testid' && arg === 'onboarding-confirm-handle')
      push({ state: 'save' });
    else if (kind === 'locator' && arg === '[data-auth-email-method]')
      push({ state: 'email' });
  }

  /**
   * Which step a lookup must land on to resolve, or null when the fake does
   * not track it.
   */
  function expectedOf(kind, arg) {
    if (kind === 'role') {
      if (arg?.level === 1) return { state: 'profile' };
      if (arg?.name === SAVE_HEADING) return { state: 'save' };
      if (arg?.name === EMAIL_HEADING) return { state: 'email' };
      return null;
    }
    if (kind === 'testid' && arg === 'otp-autofill-input')
      return { state: 'otp' };
    if (kind === 'text') {
      if (typeof arg === 'string' && arg.startsWith('jov.ie/'))
        return { state: 'save', handle: arg.slice('jov.ie/'.length) };
      return { state: 'catalog' };
    }
    if (kind === 'locator') {
      if (typeof arg === 'string' && arg.includes('onboarding-music-step'))
        return { state: 'catalog' };
      if (typeof arg === 'string' && arg.startsWith('a[href^='))
        return { state: 'profile' };
      if (arg === '[data-auth-email-method]') return { state: 'save' };
      return null;
    }
    return null;
  }

  function makeLocator(kind, arg) {
    const expected = expectedOf(kind, arg);
    const locator = {
      and: () => locator,
      first: () => locator,
      last: () => locator,
      filter: () => locator,
      getByTestId: id => makeLocator('testid', id),
      getByLabel: label => makeLocator('label', label),
      getByText: text => makeLocator('text', text),
      waitFor: async () => {
        if (!expected) return;
        if (current().state !== expected.state)
          throw new Error(
            `walk is on the ${current().state} step, not the ${expected.state} step`
          );
        if (expected.handle !== undefined && handle !== expected.handle)
          throw new Error(
            `the picked address was lost: ${
              handle ? 'jov.ie/' + handle : 'none'
            } instead of jov.ie/${expected.handle}`
          );
      },
      isVisible: async () => false,
      click: async () => {
        transition(kind, arg);
      },
      fill: async value => {
        if (kind === 'label' && arg === 'Your Address') handle = value;
        onFill?.(arg, value);
      },
    };
    return locator;
  }

  return Object.assign(new EventEmitter(), {
    url: () => current().url,
    /** The handle the walk typed into the address step, if it got there. */
    pickedHandle: () => handle,
    goto: vi.fn(async target => {
      const response = goto ? await goto(target) : undefined;
      push({
        state: new URL(target, origin).pathname === '/' ? 'home' : 'profile',
        url: target,
      });
      return response;
    }),
    waitForURL: async predicate => {
      if (!predicate(new URL(current().url)))
        throw new Error(`walk left the expected URL: ${current().url}`);
    },
    goBack: vi.fn(async () => {
      // The pre-fix bug: Back at the email step leaves sign-up for the homepage.
      if (backLeaves && current().state === 'email') {
        push({ state: 'home', url: origin + '/' });
        return;
      }
      if (top > 0) top -= 1;
    }),
    goForward: vi.fn(async () => {
      if (top < stack.length - 1) top += 1;
    }),
    reload: vi.fn(async () => {}),
    getByRole: vi.fn((_role, options = {}) => makeLocator('role', options)),
    getByTestId: id => makeLocator('testid', id),
    getByLabel: label => makeLocator('label', label),
    getByText: text => makeLocator('text', text),
    locator: vi.fn(selector => makeLocator('locator', selector)),
  });
}
