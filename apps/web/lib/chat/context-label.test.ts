import { describe, expect, it } from 'vitest';
import {
  isChatContextTemplatePlaceholder,
  profileContextMeta,
  resolveChatRailContextLabel,
} from './context-label';

describe('isChatContextTemplatePlaceholder', () => {
  it('detects wire-syntax template tokens', () => {
    expect(isChatContextTemplatePlaceholder('<title>')).toBe(true);
    expect(isChatContextTemplatePlaceholder('<name>')).toBe(true);
    expect(isChatContextTemplatePlaceholder('<id>')).toBe(true);
  });

  it('ignores real labels and empty values', () => {
    expect(isChatContextTemplatePlaceholder('Midnight Drive')).toBe(false);
    expect(isChatContextTemplatePlaceholder('Tim White')).toBe(false);
    expect(isChatContextTemplatePlaceholder('')).toBe(false);
    expect(isChatContextTemplatePlaceholder(null)).toBe(false);
    expect(isChatContextTemplatePlaceholder(undefined)).toBe(false);
  });
});

describe('resolveChatRailContextLabel', () => {
  it('returns the trimmed label when it is a real value', () => {
    expect(resolveChatRailContextLabel('release', '  Midnight Drive  ')).toBe(
      'Midnight Drive'
    );
  });

  it('falls back to a kind label for template placeholders', () => {
    expect(resolveChatRailContextLabel('release', '<title>')).toBe('Release');
    expect(resolveChatRailContextLabel('artist', '<name>')).toBe('Artist');
    expect(resolveChatRailContextLabel('track', '<title>')).toBe('Track');
  });

  it('falls back to a kind label for empty values', () => {
    expect(resolveChatRailContextLabel('artist', null)).toBe('Artist');
    expect(resolveChatRailContextLabel('track', '   ')).toBe('Track');
    expect(resolveChatRailContextLabel('tour-date', undefined)).toBe(
      'Tour Date'
    );
  });
});

describe('profileContextMeta', () => {
  it('counts the basics and says who can open the page', () => {
    expect(
      profileContextMeta(
        { basics: { done: 4, total: 4 }, visibility: 'pending' },
        'Profile Context'
      )
    ).toBe('4 of 4 Basics · Private until we confirm it’s you');
    expect(profileContextMeta({ basics: { done: 0, total: 4 } }, 'Other')).toBe(
      '0 of 4 Basics'
    );
  });

  it('uses the fallback when there is no count', () => {
    expect(profileContextMeta(null, 'Profile Context')).toBe('Profile Context');
    expect(
      profileContextMeta({ visibility: 'public' }, 'Profile Context')
    ).toBe('Profile Context · Public');
  });
});
