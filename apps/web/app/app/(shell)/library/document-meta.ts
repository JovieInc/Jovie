import type { CreatorDocumentListItem } from '@/lib/creator-documents/types';

const WORDS_PER_MINUTE = 150;

/** Derived from the live text only: words, estimated spoken length, scenes. */
export function formatDocumentMeta(
  kind: CreatorDocumentListItem['kind'],
  plainText: string
): string {
  const words = plainText.trim() ? plainText.trim().split(/\s+/u).length : 0;
  const parts = [`${words} ${words === 1 ? 'word' : 'words'}`];
  if (kind === 'script' && words > 0) {
    const seconds = Math.round((words / WORDS_PER_MINUTE) * 60);
    parts.unshift(
      `~${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} spoken`
    );
    const scenes = plainText
      .split('\n')
      .filter(line => /^\s*(INT\.|EXT\.|SCENE\b)/iu.test(line)).length;
    if (scenes > 0)
      parts.push(`${scenes} ${scenes === 1 ? 'scene' : 'scenes'}`);
  }
  return parts.join(' · ');
}
