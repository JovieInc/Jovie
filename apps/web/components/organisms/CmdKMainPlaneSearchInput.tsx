'use client';

import { CompositeField, HostDrawnInput } from '@jovie/ui';
import { Search } from 'lucide-react';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

interface CmdKMainPlaneSearchInputProps {
  readonly value: string;
  readonly open: boolean;
  readonly onQueryChange: (query: string) => void;
  readonly onKeyDown: (event: KeyboardEvent) => void;
  readonly listId: string;
  readonly activeRowId: string | null;
  readonly descriptionId: string;
}

export function CmdKMainPlaneSearchInput({
  value,
  open,
  onQueryChange,
  onKeyDown,
  listId,
  activeRowId,
  descriptionId,
}: CmdKMainPlaneSearchInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  // The palette mounts this input in the shell header from an effect, so the
  // `value` prop arrives a commit late. Driving the input from that prop
  // dropped keys on fast typing ("settings" became "setns"). The input owns
  // its draft; the prop only wins for external changes (reset on close).
  const [draft, setDraft] = useState(value);
  const draftRef = useRef(value);
  const lastValueRef = useRef(value);
  // Echoes of keystrokes already applied locally that may arrive late from
  // the parent value prop after the draft was updated.
  const inboundEchoesRef = useRef<Set<string>>(new Set());

  useLayoutEffect(() => {
    if (value === lastValueRef.current) return;
    lastValueRef.current = value;
    const echoes = inboundEchoesRef.current;
    if (echoes.has(value)) {
      // A late echo of something the user already typed.
      if (value === draftRef.current) echoes.clear();
      return;
    }
    echoes.clear();
    draftRef.current = value;
    setDraft(value);
  }, [value]);

  useLayoutEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  return (
    // One field frame around the icon, the text control and the Esc hint, so
    // keyboard focus rings the whole field and follows its radius instead of
    // a square ring on the bare input. The header draws the surface.
    <div className='flex h-full min-w-0 flex-1 items-center text-sm text-primary-token'>
      <CompositeField shape='md' size='sm' surface='none' className='w-full'>
        <Search
          className='size-4 shrink-0 text-tertiary-token'
          aria-hidden='true'
        />
        <HostDrawnInput
          ref={inputRef}
          id={`${listId}-input`}
          type='search'
          value={draft}
          onChange={event => {
            const next = event.target.value;
            inboundEchoesRef.current.add(next);
            draftRef.current = next;
            setDraft(next);
            onQueryChange(next);
          }}
          onKeyDown={(event: ReactKeyboardEvent<HTMLInputElement>) => {
            event.stopPropagation();
            onKeyDown(event.nativeEvent);
          }}
          placeholder='Search Jovie or run a command…'
          className='min-w-0 flex-1 appearance-none'
          aria-label='Command Palette Search'
          role='combobox'
          aria-autocomplete='list'
          aria-controls={listId}
          aria-activedescendant={activeRowId ?? undefined}
          aria-describedby={descriptionId}
          aria-expanded={open}
          data-testid='command-palette-header-input'
        />
        <span className='hidden shrink-0 text-2xs font-medium text-quaternary-token sm:inline'>
          Esc
        </span>
      </CompositeField>
    </div>
  );
}
