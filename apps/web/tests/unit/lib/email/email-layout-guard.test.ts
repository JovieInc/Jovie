/**
 * Guard for JOV-17955: every email builder renders through the one shared
 * layout and writes no colours or chrome of its own. Colours live only in
 * lib/email/theme.ts.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EMAIL_BUILDER_CASES } from './email-builder-cases';

const WEB_ROOT = join(__dirname, '../../../..');
const TEMPLATES_DIR = 'lib/email/templates';
const EXTRA_BUILDER_FILES = ['lib/waitlist/invite.ts'];
const HELPER_ONLY_FILES = new Set([`${TEMPLATES_DIR}/personalization.ts`]);

const HEX_COLOUR = /#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?(?:[0-9a-fA-F]{2})?\b/g;
const HAND_WRITTEN_CHROME = /style=|<table|<body|<!DOCTYPE|bgcolor/gi;
const LAYOUT_IMPORT = /from '(?:\.\.\/layout|@\/lib\/email\/layout)'/;

/** Builder files with hand-written HTML or colours. JOV-17955 took it to zero. */
const KNOWN_VIOLATIONS: readonly string[] = [];

function builderFiles(): string[] {
  const templates = readdirSync(join(WEB_ROOT, TEMPLATES_DIR))
    .filter(name => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map(name => `${TEMPLATES_DIR}/${name}`)
    .filter(file => !HELPER_ONLY_FILES.has(file));
  return [...templates, ...EXTRA_BUILDER_FILES].sort();
}

function violationsFor(file: string): string[] {
  const source = readFileSync(join(WEB_ROOT, file), 'utf8');
  const problems: string[] = [];
  for (const match of source.match(HEX_COLOUR) ?? []) {
    problems.push(`${file}: hex colour ${match}`);
  }
  for (const match of source.match(HAND_WRITTEN_CHROME) ?? []) {
    problems.push(`${file}: hand-written markup ${match}`);
  }
  if (!LAYOUT_IMPORT.test(source)) {
    problems.push(`${file}: does not import the shared email layout`);
  }
  return problems;
}

describe('email layout guard (JOV-17955)', () => {
  it('has no builder writing its own colours or chrome', () => {
    const violations = builderFiles().flatMap(violationsFor);
    expect(violations).toEqual(KNOWN_VIOLATIONS);
  });

  it('keeps every builder file in the rendered case list', () => {
    const covered = new Set(EMAIL_BUILDER_CASES.map(c => c.file));
    const missing = builderFiles().filter(file => !covered.has(file));
    expect(missing).toEqual([]);
    expect(EMAIL_BUILDER_CASES).toHaveLength(18);
  });

  it('keeps colours in the theme module only', () => {
    const layout = readFileSync(join(WEB_ROOT, 'lib/email/layout.ts'), 'utf8');
    expect(layout.match(HEX_COLOUR) ?? []).toEqual([]);
  });

  describe.each(EMAIL_BUILDER_CASES)('$id', emailCase => {
    const email = emailCase.render();

    it('renders through the shared layout', () => {
      expect(email.html).toContain('class="jv-container"');
      expect(email.html).toContain('name="color-scheme" content="light dark"');
    });

    it('has at most one button', () => {
      const buttons = email.html.match(/class="jv-button"/g) ?? [];
      expect(buttons.length).toBeLessThanOrEqual(1);
    });

    it('has a plain-text version and a subject', () => {
      expect(email.subject.trim()).not.toBe('');
      expect(email.text.trim()).not.toBe('');
      expect(email.text).not.toMatch(/<[a-z][^>]*>/i);
    });

    it('signs fan email from the artist with one Powered by Jovie line', () => {
      const poweredBy = email.html.match(/Powered by Jovie/g) ?? [];
      expect(poweredBy).toHaveLength(emailCase.fromArtist ? 1 : 0);
      expect(email.html).not.toMatch(/made with jovie/i);
    });
  });

  it('never ships the old indigo button colour', () => {
    for (const emailCase of EMAIL_BUILDER_CASES) {
      expect(emailCase.render().html.toLowerCase()).not.toContain('#4f46e5');
    }
  });

  it('resolves case files relative to apps/web', () => {
    for (const emailCase of EMAIL_BUILDER_CASES) {
      expect(relative(WEB_ROOT, join(WEB_ROOT, emailCase.file))).toBe(
        emailCase.file
      );
    }
  });
});
