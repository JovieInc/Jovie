'use client';

// @coverage-via apps/web/tests/unit/dashboard/ContactsTable.test.tsx

import { type FocusEvent, type RefObject, useEffect } from 'react';

/** Focus can move through the row and through portals owned by its controls. */
export function useTableEditorBoundary(
  row: RefObject<HTMLTableRowElement | null>,
  owner: string,
  trigger: RefObject<HTMLElement | null>,
  onExit: () => void
) {
  function isInside(target: EventTarget | null) {
    return (
      target instanceof Node &&
      (!!row.current?.contains(target) ||
        !!trigger.current?.contains(target) ||
        (target instanceof Element &&
          target
            .closest('[data-table-editor-owner]')
            ?.getAttribute('data-table-editor-owner') === owner))
    );
  }

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (!isInside(event.target)) onExit();
    }
    document.addEventListener('click', handleOutsideClick, true);
    return () =>
      document.removeEventListener('click', handleOutsideClick, true);
  });

  return (event: FocusEvent<HTMLTableRowElement>) => {
    // A null relatedTarget also occurs when the window loses focus.
    if (event.relatedTarget && !isInside(event.relatedTarget)) onExit();
  };
}
