'use client';

import { Button } from '@jovie/ui/atoms/button';
import {
  SELECT_TRIGGER_CLASSES,
  SELECT_TRIGGER_ICON,
} from '@jovie/ui/lib/dropdown-styles';
import { ChevronDown } from 'lucide-react';
import { useRef, useState } from 'react';

type SelectModule = typeof import('@jovie/ui/atoms/select');

const OPEN_KEYS = ['Enter', ' ', 'ArrowDown', 'ArrowUp'];

interface Props {
  readonly value: 'visible' | 'hidden';
  readonly disabled?: boolean;
  readonly onValueChange: (value: string) => void;
}

/** Keep the closed field cheap. The first open hands keyboard and focus management to Select. */
export function LibraryLinkAccess(field: Props) {
  const [menu, setMenu] = useState<SelectModule | null>(null);
  const pending = useRef(false);
  const [failed, setFailed] = useState(false);
  if (menu) {
    return (
      <menu.Select defaultOpen {...field}>
        <menu.SelectTrigger aria-label='Link Access'>
          <menu.SelectValue />
        </menu.SelectTrigger>
        <menu.SelectContent>
          <menu.SelectItem value='hidden'>Private</menu.SelectItem>
          <menu.SelectItem value='visible'>Public</menu.SelectItem>
        </menu.SelectContent>
      </menu.Select>
    );
  }

  async function open(trigger: HTMLButtonElement) {
    if (pending.current || trigger.disabled) return;
    trigger.focus();
    pending.current = true;
    setFailed(false);
    try {
      const loaded = await import('@jovie/ui/atoms/select');
      // A slow chunk must never take focus back after Escape or Tab.
      if (pending.current && trigger.isConnected && !trigger.disabled)
        setMenu(loaded);
    } catch {
      if (pending.current) setFailed(true);
    } finally {
      pending.current = false;
    }
  }

  const isPublic = field.value === 'visible';
  return (
    <>
      <Button
        variant='secondary'
        className={SELECT_TRIGGER_CLASSES}
        role='combobox'
        aria-label='Link Access'
        aria-expanded={false}
        aria-haspopup='listbox'
        disabled={field.disabled}
        onBlur={() => {
          pending.current = false;
        }}
        onClick={event => void open(event.currentTarget)}
        onKeyDown={event => {
          const { ctrlKey, metaKey, altKey, key } = event;
          if (key === 'Escape' && pending.current) {
            event.stopPropagation();
            event.preventDefault();
            pending.current = false;
          } else if (OPEN_KEYS.includes(key)) {
            event.preventDefault();
            void open(event.currentTarget);
          } else if (
            !ctrlKey &&
            !metaKey &&
            !altKey &&
            key.toLowerCase() === 'p'
          ) {
            // Both options start with P. Radix cycles between them on a closed trigger.
            field.onValueChange(isPublic ? 'hidden' : 'visible');
          }
        }}
      >
        <span className='flex items-center justify-between gap-1.5'>
          <span>{isPublic ? 'Public' : 'Private'}</span>
          <ChevronDown strokeWidth={1.5} className={SELECT_TRIGGER_ICON} />
        </span>
      </Button>
      {failed && <span role='alert'>Couldn’t load options. Try again.</span>}
    </>
  );
}
