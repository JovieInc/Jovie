import { expect, it } from 'vitest';
import { creatorPath, disclosure } from '../../e2e/utils/creator-capture';

const base = 'http://localhost:3100/app';
it('discovers new creator views without leaking auth or operator URLs', () => {
  expect(creatorPath('/app/new?view=all&token=secret&tab=music', base)).toBe(
    '/app/new?tab=music&view=all'
  );
  for (const path of [
    '//example.org/app',
    '/app/ov',
    '/app/OV/chat',
    '/app/%6fv',
    '/app/admin',
    '/app/settings/admin',
    '/app/book-preview',
    '/app?panel=admin',
    '/app/auth/callback',
    '/app/[id]',
    '/api/dev/test-auth/enter',
  ]) {
    expect(creatorPath(path, base), path).toBeNull();
  }
});

it('only opens disclosures and rejects even destructive dialog triggers', () => {
  const button = document.createElement('button');
  button.setAttribute('aria-label', 'Options');
  expect(disclosure(button)).toBeNull();
  button.setAttribute('aria-haspopup', 'menu');
  expect(disclosure(button)).toBe('menu Options');
  button.setAttribute('aria-haspopup', 'dialog');
  expect(disclosure(button)).toBe('dialog Options');
  for (const action of [
    'Send',
    'Pay',
    'Delete',
    'Publish',
    'Subscribe',
    'Remove',
    'Sign out',
  ]) {
    button.textContent = action;
    expect(disclosure(button), action).toBeNull();
  }
  button.textContent = '';
  button.setAttribute('role', 'tab');
  expect(disclosure(button)).toBe('tab Options');
  button.type = 'submit';
  expect(disclosure(button)).toBeNull();
});
