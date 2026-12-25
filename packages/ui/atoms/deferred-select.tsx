'use client';

import { ChevronDown } from 'lucide-react';
import { useRef, useState } from 'react';
import {
  SELECT_TRIGGER_CLASSES,
  SELECT_TRIGGER_ICON,
} from '../lib/dropdown-styles';
import { PlainButton } from './plain-button';

type SelectModule = typeof import('./select');

const OPEN_KEYS = ['Enter', ' ', 'ArrowDown', 'ArrowUp'];

interface Props {
  readonly label: string;
  readonly value: string;
  readonly options: readonly { value: string; label: string }[];
  readonly disabled?: boolean;
  readonly onValueChange: (value: string) => void;
}

/** Keep the closed field cheap. The first open hands keyboard and focus management to Select. */
export function DeferredSelect({ label, options, ...field }: Props) {
  const [menu, setMenu] = useState<SelectModule | null>(null);
  const pending = useRef(false);
  const search = useRef({ text: '', time: 0 });
  const [failed, setFailed] = useState(false);
  if (menu) {
    return (
      <menu.Select defaultOpen {...field}>
        <menu.SelectTrigger aria-label={label}>
          <menu.SelectValue />
        </menu.SelectTrigger>
        <menu.SelectContent>
          {options.map(option => (
            <menu.SelectItem key={option.value} value={option.value}>
              {option.label}
            </menu.SelectItem>
          ))}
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
      const loaded = await import('./select');
      // A slow chunk must never take focus back after Escape or Tab.
      if (pending.current && trigger.isConnected && !trigger.disabled)
        setMenu(loaded);
    } catch {
      if (pending.current) setFailed(true);
    } finally {
      pending.current = false;
    }
  }

  const start = options.findIndex(item => item.value === field.value);
  return (
    <>
      <PlainButton
        className={SELECT_TRIGGER_CLASSES}
        role='combobox'
        aria-label={label}
        aria-expanded={false}
        aria-haspopup='listbox'
        disabled={field.disabled}
        onBlur={() => {
          pending.current = false;
        }}
        onClick={event => void open(event.currentTarget)}
        onKeyDown={event => {
          const { ctrlKey, metaKey, altKey, timeStamp } = event;
          if (event.key === 'Escape' && pending.current) {
            event.stopPropagation();
            event.preventDefault();
            pending.current = false;
          } else if (OPEN_KEYS.includes(event.key)) {
            event.preventDefault();
            void open(event.currentTarget);
          } else if (
            !ctrlKey &&
            !metaKey &&
            !altKey &&
            event.key.length === 1
          ) {
            const key = event.key.toLowerCase();
            const { text: prior, time } = search.current;
            const text =
              timeStamp - time > 1000 || prior === key ? key : prior + key;
            search.current = { text, time: timeStamp };
            const ordered = options
              .slice(start + 1)
              .concat(options.slice(0, start));
            const match = ordered.find(item =>
              item.label.toLowerCase().startsWith(text)
            );
            if (match) field.onValueChange(match.value);
          }
        }}
      >
        <span>{options[start]?.label}</span>
        <ChevronDown strokeWidth={1.5} className={SELECT_TRIGGER_ICON} />
      </PlainButton>
      {failed && <span role='alert'>Couldn’t load options. Try again.</span>}
    </>
  );
}
