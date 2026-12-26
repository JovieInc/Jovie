// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { expect, it } from 'vitest';

// Legacy surfaces without a stable person id. Ratchet per file so removing
// one cannot grant another feature permission to add an unseeded portrait.
const baseline: Record<string, number> = {
  'app/app/(shell)/admin/investors/page.tsx': 1,
  'components/features/dashboard/organisms/EarningsTab.tsx': 1,
  'components/features/dashboard/organisms/ProfileEditorSection.tsx': 1,
  'components/features/dashboard/organisms/onboarding/OnboardingProfileReviewStep.tsx': 1,
  'components/features/dashboard/organisms/profile-contact-sidebar/ProfileContactHeader.tsx': 2,
  'components/molecules/ArtistCard.tsx': 1,
  'components/organisms/AvatarUpload.tsx': 1,
  'components/organisms/BlogPostPage.tsx': 1,
};
const tags =
  /^(Avatar|AvatarUploadable|PersonFallback|UserAvatar|EntityHeaderThumbnail|DrawerEntityAvatar|PersonCell|IdentityCell)$/;
it('requires stable ids on new person avatars and rejects personal fields as seeds', () => {
  const files = execFileSync(
    'git',
    ['ls-files', '-z', '--', 'app/**/*.tsx', 'components/**/*.tsx'],
    { encoding: 'utf8' }
  ).split('\0');
  const missing: Record<string, number> = {};
  for (const file of files) {
    if (!file || /\.(stories|test|spec)\.|\(marketing\)|^app\/ui\//.test(file))
      continue;
    const text = readFileSync(file, 'utf8');
    if (
      !/<(Avatar|UserAvatar|PersonFallback|EntityHeaderThumbnail|DrawerEntityAvatar|PersonCell|IdentityCell)\b|<AvatarUploadable\b/.test(
        text
      )
    )
      continue;
    const source = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true
    );
    function visit(node: ts.Node) {
      if (
        (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) &&
        tags.test(node.tagName.getText())
      ) {
        const attributes = node.attributes.properties.filter(ts.isJsxAttribute);
        const attr = (key: string) =>
          attributes
            .find(a => a.name.getText() === key)
            ?.initializer?.getText();
        const seed = attr('seed');
        if (seed) {
          expect(seed, file).not.toMatch(
            /name|email|phone|handle|hash|^\{(?:undefined|null)\}$/i
          );
        } else if (
          !/^['"](event|artwork|connection)['"]$/.test(
            attr('variant') ?? attr('shape') ?? ''
          ) &&
          !attributes.some(a => a.name.getText() === 'agent') &&
          ![
            'components/organisms/table/cells/IdentityCell.tsx',
            'components/organisms/AvatarUploadable.tsx',
          ].includes(file)
        ) {
          missing[file] = (missing[file] ?? 0) + 1;
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  for (const [file, count] of Object.entries(missing))
    expect(count, file).toBeLessThanOrEqual(baseline[file] ?? 0);
});
