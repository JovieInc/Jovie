import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { EMAIL_BUILDER_FILES } from '../../../.github/scripts/pr-visual-non-rendering-email.mjs';
import { NON_RENDERING_FILES } from '../../../.github/scripts/pr-visual-non-rendering-files.mjs';

const TEMPLATES = 'apps/web/lib/email/templates';
const DRAWN_ON_A_SCREEN = ['personalization.ts', 'release-day-notification.ts'];

describe('email builder visual routing (JOV-17955)', () => {
  it('does not photograph an app screen for an email builder', () => {
    expect(routeChangedFiles(EMAIL_BUILDER_FILES)).toMatchObject({
      shouldReview: false,
      routes: [],
      reason: 'no-ui-change',
    });
  });

  it('places every email template', () => {
    const root = path.resolve(import.meta.dirname, '../../..');
    const unlisted = readdirSync(path.join(root, TEMPLATES))
      .filter(name => name.endsWith('.ts') && !name.endsWith('.test.ts'))
      .filter(name => !NON_RENDERING_FILES.has(`${TEMPLATES}/${name}`));
    expect(unlisted.sort()).toEqual(DRAWN_ON_A_SCREEN);
  });

  it('still photographs a file that feeds a screen', () => {
    for (const name of DRAWN_ON_A_SCREEN)
      expect(
        routeChangedFiles([...EMAIL_BUILDER_FILES, `${TEMPLATES}/${name}`])
      ).toMatchObject({ shouldReview: true });
  });
});
