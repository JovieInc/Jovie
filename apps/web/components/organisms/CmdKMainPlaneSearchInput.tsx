'use client';

import { CompositeField, HostDrawnInput } from '@jovie/ui';
import { Search } from 'lucide-react';
import {
  type ComponentPropsWithRef,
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
    <CmdKSearchField
      ref={inputRef}
      id={`${listId}-input`}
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
      aria-controls={listId}
      aria-activedescendant={activeRowId ?? undefined}
      aria-describedby={descriptionId}
      aria-expanded={open}
    />
  );
}

type CmdKSearchFieldProps = Omit<
  ComponentPropsWithRef<'input'>,
  'type' | 'role' | 'placeholder' | 'className'
>;

/**
 * The command palette search, shared by the dialog and the main-plane header:
 * the icon, the combobox input and the Esc hint sit in one CompositeField, so
 * keyboard focus rings the whole field and follows its radius instead of a
 * square ring on the bare input. The host draws the surface.
 */
export function CmdKSearchField(props: CmdKSearchFieldProps) {
  return (
    <div className='flex h-full min-w-0 flex-1 items-center text-sm text-primary-token'>
      <CompositeField shape='md' size='sm' surface='none' className='w-full'>
        <Search className='size-4 shrink-0 text-tertiary-token' />
        <HostDrawnInput
          type='search'
          placeholder='Search Jovie or run a command…'
          className='min-w-0 flex-1 appearance-none'
          aria-label='Command Palette Search'
          role='combobox'
          aria-autocomplete='list'
          data-testid='command-palette-header-input'
          {...props}
        />
        <span className='hidden shrink-0 text-2xs font-medium text-quaternary-token sm:inline'>
          Esc
        </span>
      </CompositeField>
    </div>
  );
}
