import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  'components/organisms/PlaylistDetailContent.tsx',
  'utf8'
);

describe('public playlist CTA style guard', () => {
  it('keeps the Spotify open action neutral with provider color only on the icon', () => {
    expect(source).not.toContain('rounded-full bg-[#1DB954]');
    expect(source).not.toContain('transition-opacity hover:opacity-90');
    expect(source).toContain('rounded-full bg-surface-1');
    expect(source).toContain(
      'text-primary-token transition-colors hover:bg-surface-2'
    );
    expect(source).toContain("className='h-5 w-5 text-brand-spotify'");
  });
});
