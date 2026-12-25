import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { colocatedStoryRoute } from '../../../.github/scripts/pr-visual-colocated-story.mjs';

const story = id => `/iframe.html?id=${id}&viewMode=story`;
const banner =
  'apps/web/components/features/dashboard/organisms/release-provider-matrix/AppleMusicSyncBanner';

function fixture(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'colocated-story-'));
  for (const [file, source] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), source);
  }
  return root;
}

test('a component with a states story captures its composed state, not its loading one', () => {
  const route = story(
    'dashboard-organisms-releaseprovidermatrix-applemusicsyncbanner-states--partial-match-without-artist-url'
  );
  for (const file of [
    `${banner}.tsx`,
    `${banner}.stories.tsx`,
    `${banner}.states.stories.tsx`,
  ]) {
    assert.equal(colocatedStoryRoute(file), route, file);
    const plan = routeChangedFiles([file]);
    assert.deepEqual(plan.routes, [route], file);
    assert.equal(plan.missingCoverage, undefined, file);
  }
});

test('the meta title wins over a fixture title above it', () => {
  const root = fixture({
    'apps/web/components/features/Card.stories.tsx': [
      "const release = { title: 'Skyline Dreams' };",
      'const meta = {',
      "  title: 'Features/Card',",
      '} satisfies Meta;',
      'export const Loading: Story = {};',
      'export const WithCover: Story = {};',
    ].join('\n'),
  });
  assert.equal(
    colocatedStoryRoute('apps/web/components/features/Card.tsx', root),
    story('features-card--with-cover')
  );
});

test('placeholder-only, untitled and story-less files stay fail-closed', () => {
  const root = fixture({
    'apps/web/components/features/Spinner.stories.tsx': [
      "const meta = { title: 'Features/Spinner' };",
      'export const Loading: Story = {};',
      'export const EmptyList: Story = {};',
    ].join('\n'),
    'apps/web/components/features/Untitled.stories.tsx': [
      'const meta = { component: Untitled };',
      'export const Partial: Story = {};',
    ].join('\n'),
  });
  for (const file of [
    'apps/web/components/features/Spinner.tsx',
    'apps/web/components/features/Untitled.tsx',
    'apps/web/components/features/Missing.tsx',
    'apps/web/lib/dial/dial-keyboard.ts',
  ]) {
    assert.equal(colocatedStoryRoute(file, root), null, file);
  }
  const preview = 'apps/web/lib/music-resolver/ResolverPreview.tsx';
  assert.deepEqual(routeChangedFiles([preview]).missingCoverage, [
    { file: preview, reason: 'unsupported-surface' },
  ]);
});
