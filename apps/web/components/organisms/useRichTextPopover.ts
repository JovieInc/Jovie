'use client';

import {
  autoUpdate,
  flip,
  offset,
  shift,
  size,
  useFloating,
} from '@floating-ui/react';
import { type Editor, posToDOMRect } from '@tiptap/core';
import { useLayoutEffect } from 'react';

export function useRichTextPopover(editor: Editor, kind: 'toolbar' | 'blocks') {
  const {
    refs: { setPositionReference, setFloating },
    floatingStyles,
    update,
  } = useFloating({
    strategy: 'fixed',
    placement: kind === 'toolbar' ? 'top' : 'bottom-start',
    middleware: [
      offset(6),
      flip(),
      shift({ padding: 8 }),
      size({
        padding: 8,
        apply({ availableHeight, availableWidth, elements }) {
          elements.floating.style.maxHeight = `${Math.max(0, availableHeight)}px`;
          elements.floating.style.maxWidth = `${Math.max(0, availableWidth)}px`;
        },
      }),
    ],
    whileElementsMounted: autoUpdate,
  });

  useLayoutEffect(() => {
    setPositionReference({
      contextElement: editor.view.dom,
      getBoundingClientRect: () => {
        const { from, to } = editor.state.selection;
        return posToDOMRect(editor.view, from, to);
      },
    });
  }, [editor, setPositionReference]);

  useLayoutEffect(() => {
    update();
  });

  return { floatingStyles, setFloating };
}
