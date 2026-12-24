// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LIBRARY_WORK_TITLES } from '../../../../../.github/scripts/pr-visual-capture-app-fixtures.mjs';
import { DEMO_RELEASE_TITLE } from '../../../../../.github/scripts/pr-visual-capture-launch.mjs';
import { LINKS_CAPTURE_SELECTED_TITLE } from '../../../../../.github/scripts/pr-visual-links-capture.mjs';
import { SCREEN_CERT_LINKS_FIXTURE } from '../../../app/app/(shell)/links/_lib/screen-cert-fixture';
import { DEMO_ARTIST_PUBLIC_RELEASES } from '../../../lib/demo-personas';

const libraryFixtures = [
  'LibraryCatalogRenderFixture',
  'LibraryWorkRenderFixture',
]
  .map(name =>
    readFileSync(
      resolve(__dirname, `../../../lib/screen-cert/${name}.tsx`),
      'utf8'
    )
  )
  .join('\n');

describe('Demo artist rendered capture fixture contract (JOV-17950)', () => {
  it('waits for a release the demo catalog shows', () => {
    expect(DEMO_ARTIST_PUBLIC_RELEASES.map(release => release.title)).toContain(
      DEMO_RELEASE_TITLE
    );
  });

  it('selects a row the links fixture shows', () => {
    expect(SCREEN_CERT_LINKS_FIXTURE.map(row => row.title)).toContain(
      LINKS_CAPTURE_SELECTED_TITLE
    );
  });

  it.each(LIBRARY_WORK_TITLES)('finds the library row %s', title => {
    expect(libraryFixtures).toContain(`title: '${title}'`);
  });
});
