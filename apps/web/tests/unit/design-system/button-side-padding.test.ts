import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Button owns its side padding: 16px on a 32px face (Tim, 2026-12-27). Call
 * sites used to carry 8 to 14px of their own, so a fix in the shared part never
 * reached them. The painted check sees the screens it opens; this sees them all.
 */
const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');

/** Text that behaves as a row, a field or a quiet inline link, not a pill. */
const NOT_A_BUTTON_FACE: Readonly<Record<string, string>> = {
  'app/app/(shell)/admin/ops/HudDashboardClient.tsx': 'inline count',
  'app/app/(shell)/library/LibrarySurface.tsx': 'inline filter text',
  'components/features/admin/agent-os/AgentOsRunsPanel.tsx': 'inline text',
  'components/features/dashboard/organisms/profile-contact-sidebar/ProfileAboutTab.tsx':
    'editable text and rows',
  'components/features/dashboard/organisms/release-provider-matrix/ReleaseTableSubheader.tsx':
    'icon only',
};

function sources(dir: string): string[] {
  return readdirSync(join(WEB_ROOT, dir), {
    recursive: true,
    withFileTypes: true,
  })
    .filter(
      entry =>
        entry.isFile() &&
        entry.name.endsWith('.tsx') &&
        !/\.(?:test|stories)\./.test(entry.name)
    )
    .map(entry => relative(WEB_ROOT, join(entry.parentPath, entry.name)));
}

function narrowedButtons(source: string): string[] {
  const tags = source.match(/<(?:Drawer)?Button\b[\s\S]*?(?<!=)>/g) ?? [];
  return tags.filter(
    tag =>
      /(?<![\w:.-])px-(?:0\.5|[1-3](?:\.5)?)(?![\w.])/.test(tag) &&
      !/size='icon|variant='link'|\bw-full\b/.test(tag)
  );
}

describe('Button side padding', () => {
  it('catches a planted call site and leaves rows, icons and links alone', () => {
    const tag = (rest: string) => `<Button ${rest}>Save</Button>`;
    expect(narrowedButtons(tag("size='sm' className='px-2.5'"))).toHaveLength(
      1
    );
    expect(
      narrowedButtons(tag("onClick={() => go()} className='h-7 px-3'"))
    ).toHaveLength(1);
    expect(narrowedButtons(tag("className='px-4'"))).toHaveLength(0);
    expect(narrowedButtons(tag("className='w-full px-2'"))).toHaveLength(0);
    expect(
      narrowedButtons(tag("size='icon-sm' className='px-1'"))
    ).toHaveLength(0);
  });

  it('has no call site that makes a button narrower than the shared one', () => {
    const found = ['app', 'components']
      .flatMap(sources)
      .filter(file => !(file in NOT_A_BUTTON_FACE))
      .filter(
        file =>
          narrowedButtons(readFileSync(join(WEB_ROOT, file), 'utf8')).length > 0
      );
    expect(found).toEqual([]);
  });
});
