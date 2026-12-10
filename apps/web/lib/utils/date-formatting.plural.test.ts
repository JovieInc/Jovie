import { describe, expect, it } from 'vitest';
import { formatEnCountLabel, selectEnPluralForm } from './date-formatting';

describe('date-formatting plural helpers (JOV-17012)', () => {
  it('selectEnPluralForm picks one vs other for en-US', () => {
    expect(selectEnPluralForm(1, { one: 'task', other: 'tasks' })).toBe('task');
    expect(selectEnPluralForm(0, { one: 'task', other: 'tasks' })).toBe(
      'tasks'
    );
    expect(selectEnPluralForm(2, { one: 'task', other: 'tasks' })).toBe(
      'tasks'
    );
  });

  it('formatEnCountLabel prefixes the count with the plural form', () => {
    expect(formatEnCountLabel(1, 'article', 'articles')).toBe('1 article');
    expect(formatEnCountLabel(4, 'article', 'articles')).toBe('4 articles');
    expect(formatEnCountLabel(3, 'issue', 'issues')).toBe('3 issues');
  });
});
