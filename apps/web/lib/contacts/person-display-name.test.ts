import { expect, it } from 'vitest';
import { personDisplayName } from './person-display-name';

it.each([
  [' Ivy Park ', 'ivy', 'ivy@example.com', 'Ivy Park'],
  [null, 'ivy', null, '@ivy'],
  ['  ', ' @Ivy ', 'ivy@example.com', '@ivy'],
  ['—', 'https://example.com/@ivy/?src=list', null, '@ivy'],
  ['?', '-', ' ivy@example.com ', 'ivy@example.com'],
  [null, 'https://example.com/', 'ivy@example.com', 'ivy@example.com'],
  ['–', '@—', '—', 'Unknown contact'],
  [null, null, null, 'Unknown contact'],
])('resolves %s, %s and %s to %s', (displayName, handle, email, expected) => {
  expect(personDisplayName({ displayName, handle, email })).toBe(expected);
});
