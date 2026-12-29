import { describe, expect, it } from 'vitest';
import {
  profilePrimaryPillClassName,
  profileSecondaryPillClassName,
} from './alert-actions';

function expectCanonicalCtaGeometry(className: string) {
  expect(className).toMatch(/(?:^|\s)h-auto(?:\s|$)/);
  expect(className).toContain('min-h-8');
  expect(className).toContain('before:h-full');
  expect(className).toContain('before:min-h-11');
  expect(className).toContain('before:min-w-11');
  expect(className).toContain('before:w-full');
  expect(className).not.toMatch(/(?:^|\s)h-(?:7|11|12)(?:\s|$)/);
  expect(className).not.toContain('before:h-11');
}

describe('public-profile CTA button contract', () => {
  it('keeps primary semantic CTAs at 32px inside a 44px target', () => {
    expectCanonicalCtaGeometry(profilePrimaryPillClassName);
  });

  it('keeps secondary semantic CTAs at 32px inside a 44px target', () => {
    expectCanonicalCtaGeometry(profileSecondaryPillClassName);
  });
});
