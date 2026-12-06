'use client';

import type { Editor } from '@tiptap/core';
import type { EditorState } from '@tiptap/pm/state';
import {
  EditorContent,
  type NodeViewProps,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditorState,
} from '@tiptap/react';
import {
  createContext,
  type KeyboardEvent,
  useContext,
  useId,
  useState,
} from 'react';
import { DspServiceIcon } from '@/components/atoms/DspLogo';
import type { MentionAttributes } from './document';
import { EntityMention } from './mention-node';

export interface MentionCatalog {
  readonly entities: readonly MentionAttributes[];
  readonly onOpen: (entity: MentionAttributes) => void;
}

const MentionCatalogContext = createContext<MentionCatalog | undefined>(
  undefined
);

const kindLabels = { release: 'Release', dsp: 'DSP' } as const;

export function searchMentions(
  entities: readonly MentionAttributes[],
  query: string
) {
  const words = query.toLowerCase().trim().split(/\s+/);
  return entities
    .filter(entity => {
      const value = `${entity.label} ${kindLabels[entity.kind]}`.toLowerCase();
      return words.every(word => value.includes(word));
    })
    .slice(0, 8);
}

function MentionChip({ node }: Readonly<NodeViewProps>) {
  const catalog = useContext(MentionCatalogContext);
  const entity = catalog?.entities.find(
    item => item.id === node.attrs.id && item.kind === node.attrs.kind
  );
  return (
    <NodeViewWrapper
      as='span'
      contentEditable={false}
      className='text-secondary-token'
    >
      {entity ? (
        <button
          type='button'
          onClick={() => catalog?.onOpen(entity)}
          className='group inline rounded border border-subtle bg-surface-2 px-1.5 text-xs font-medium hover:border-default hover:bg-surface-3 hover:text-primary-token focus-ring-themed'
        >
          {entity.kind === 'dsp' ? (
            <DspServiceIcon
              provider={entity.id}
              className='mr-1 inline-block size-3 align-middle grayscale group-hover:grayscale-0 group-focus-visible:grayscale-0'
            />
          ) : entity.kind === 'release' ? (
            <span
              aria-hidden='true'
              className='mr-1 inline-block size-1.5 rounded-full bg-current group-hover:bg-info group-focus-visible:bg-info'
            />
          ) : null}
          {entity.label}
        </button>
      ) : (
        node.attrs.label
      )}
    </NodeViewWrapper>
  );
}

export const InteractiveEntityMention = EntityMention.extend({
  addNodeView() {
    return ReactNodeViewRenderer(MentionChip);
  },
});

function findMention(state: EditorState) {
  const { selection } = state;
  if (
    !selection.empty ||
    !selection.$from.parent.inlineContent ||
    selection.$from.parent.type.spec.code ||
    selection.$from.marks().some(mark => mark.type.name === 'code')
  ) {
    return null;
  }

  const { $from } = selection;
  const preceding = $from.parent.textBetween(
    0,
    $from.parentOffset,
    '',
    '\uFFFC'
  );
  const match = /(?:^|[\s(])@([^@\n\uFFFC]{0,80})$/.exec(preceding);
  if (!match) return null;

  return {
    from: $from.pos - match[1].length - 1,
    to: $from.pos,
    query: match[1],
  };
}

function useMentionMenu(editor: Editor | null, catalog?: MentionCatalog) {
  const [dismissedFrom, setDismissedFrom] = useState<number | null>(null);
  const [highlight, setHighlight] = useState({ query: '', index: 0 });
  const listId = useId();
  const match = useEditorState({
    editor,
    selector: ({ editor: current }) =>
      current?.isEditable && catalog ? findMention(current.state) : null,
  });
  const items = match
    ? searchMentions(catalog?.entities ?? [], match.query)
    : [];
  const index =
    match?.query === highlight.query
      ? Math.min(highlight.index, items.length - 1)
      : 0;
  const open = Boolean(match && dismissedFrom !== match.from);

  function pick(entity: MentionAttributes) {
    if (!match || !editor) return;
    editor
      .chain()
      .focus()
      .insertContentAt({ from: match.from, to: match.to }, [
        { type: EntityMention.name, attrs: entity },
        { type: 'text', text: ' ' },
      ])
      .run();
    setDismissedFrom(null);
    setHighlight({ query: '', index: 0 });
  }

  function onKeyDown(event: KeyboardEvent) {
    if (!open || !match || event.nativeEvent.isComposing) return;
    switch (event.key) {
      case 'Escape':
        setDismissedFrom(match.from);
        break;
      case 'ArrowDown':
      case 'ArrowUp':
        if (items.length === 0) return;
        setHighlight({
          query: match.query,
          index:
            (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) %
            items.length,
        });
        break;
      case 'Enter':
        if (!items[index]) return;
        pick(items[index]);
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  return {
    onKeyDownCapture: onKeyDown,
    onBeforeInput: () => {
      if (!match) setDismissedFrom(null);
    },
    onBlur: () => {
      if (match) setDismissedFrom(match.from);
    },
    menu: open ? (
      <div className='border-t border-subtle bg-surface-1 p-1 text-sm'>
        {items.length ? (
          <div
            id={listId}
            role='listbox'
            aria-label='Mention an entity'
            className='max-h-48 overflow-auto'
          >
            {items.map((item, itemIndex) => (
              <div
                key={`${item.kind}:${item.id}`}
                role='option'
                tabIndex={-1}
                aria-selected={itemIndex === index}
                className='flex cursor-pointer items-center justify-between gap-3 rounded px-2 py-1.5 aria-selected:bg-surface-3'
                onMouseDown={event => event.preventDefault()}
                onClick={() => pick(item)}
                onKeyDown={event => {
                  if (event.key === 'Enter') pick(item);
                }}
              >
                <span className='min-w-0 truncate'>{item.label}</span>
                <span className='shrink-0 text-xs text-secondary-token'>
                  {kindLabels[item.kind]}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p role='status' className='px-2 py-1.5 text-secondary-token'>
            No matching entities
          </p>
        )}
      </div>
    ) : null,
  };
}

export function MentionEditorContent({
  editor,
  catalog,
}: Readonly<{ editor: Editor | null; catalog?: MentionCatalog }>) {
  const { menu, ...events } = useMentionMenu(editor, catalog);
  return (
    <MentionCatalogContext.Provider value={catalog}>
      <div {...events}>
        <EditorContent editor={editor} />
        {menu}
      </div>
    </MentionCatalogContext.Provider>
  );
}
