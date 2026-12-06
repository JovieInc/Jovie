import { Node } from '@tiptap/core';

/**
 * Inline release mention: an atom that renders as a chip with the release's
 * real artwork. Stored as `{ type: 'releaseMention', attrs }` and flattened to
 * `@Label` in plain text. Artwork is optional; without it the chip is text only.
 */
export const ReleaseMention = Node.create({
  name: 'releaseMention',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      releaseId: { default: '' },
      label: { default: '' },
      artworkUrl: { default: null },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-release-mention]' }];
  },

  renderHTML({ node }) {
    const { releaseId, label, artworkUrl } = node.attrs as {
      releaseId: string;
      label: string;
      artworkUrl: string | null;
    };
    return [
      'span',
      {
        'data-release-mention': releaseId,
        class:
          'inline-flex items-center gap-1 rounded-full border border-subtle bg-surface-1 px-1.5 text-xs align-baseline',
      },
      ...(artworkUrl
        ? [
            [
              'img',
              {
                src: artworkUrl,
                alt: '',
                width: '14',
                height: '14',
                class: 'size-3.5 rounded-sm object-cover',
              },
            ],
          ]
        : []),
      label,
    ];
  },

  renderText({ node }) {
    return `@${String(node.attrs.label ?? '')}`;
  },
});
