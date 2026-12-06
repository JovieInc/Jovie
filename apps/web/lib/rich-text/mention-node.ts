import { Node } from '@tiptap/core';
import { mentionAttributesSchema } from './document';

export const EntityMention = Node.create({
  name: 'entityMention',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      kind: { default: null, rendered: false },
      id: { default: null, rendered: false },
      label: { default: null, rendered: false },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-entity-mention]',
        getAttrs: element => {
          const result = mentionAttributesSchema.safeParse({
            kind: element.getAttribute('data-kind'),
            id: element.getAttribute('data-id'),
            label: element.getAttribute('data-label'),
          });
          return result.success ? result.data : false;
        },
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'span',
      {
        ...HTMLAttributes,
        'data-entity-mention': '',
        'data-kind': node.attrs.kind,
        'data-id': node.attrs.id,
        'data-label': node.attrs.label,
      },
      node.attrs.label ?? '',
    ];
  },

  renderText({ node }) {
    return node.attrs.label ?? '';
  },
});
