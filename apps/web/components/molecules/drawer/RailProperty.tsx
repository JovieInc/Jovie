'use client';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  PlainButton,
} from '@jovie/ui';
import { useState } from 'react';
import { DrawerChoiceChipGroup } from './DrawerChoiceChipGroup';
import { DrawerEditableTextField } from './DrawerEditableTextField';
import type { EntityRailProperty } from './entityRailDefinition';
import { railSaveFeedback } from './railSaveFeedback';

export function RailProperty({ property }: { property: EntityRailProperty }) {
  const { editor, label, value } = property;
  const [pending, setPending] = useState<{
    base: typeof value;
    draft: string[];
    saving: boolean;
  } | null>(null);
  const selected =
    pending?.draft ?? (Array.isArray(value) ? value : [String(value)]);
  const conflict =
    pending && JSON.stringify(pending.base) !== JSON.stringify(value);
  async function save(draft: string[]) {
    if (!editor || pending?.saving) return;
    setPending({ base: value, draft, saving: true });
    try {
      if (editor.kind === 'switch') await editor.save(draft[0] === 'true');
      else if (editor.kind === 'chips') await editor.save(draft);
      else await editor.save(draft[0] ?? '');
      setPending(null);
    } catch {
      setPending({ base: value, draft, saving: false });
    }
  }
  let field;
  if (editor?.kind === 'choice') {
    field = (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <PlainButton
            type='button'
            aria-label={label + ' ' + value}
            disabled={pending?.saving}
          >
            {String(value)}
          </PlainButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end'>
          {editor.options.map(option => (
            <DropdownMenuItem
              key={option.value}
              onSelect={() => void save([option.value])}
            >
              {option.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  } else if (editor?.kind === 'chips') {
    field = (
      <DrawerChoiceChipGroup
        ariaLabel={label}
        selectedValues={selected}
        options={editor.options}
        onToggle={item =>
          void save(
            selected.includes(item)
              ? selected.filter(v => v !== item)
              : [...selected, item]
          )
        }
      />
    );
  } else if (editor?.kind === 'switch') {
    field = (
      <PlainButton
        type='button'
        role='switch'
        aria-label={label}
        aria-checked={selected[0] === 'true'}
        onClick={() => void save([String(selected[0] !== 'true')])}
      >
        {selected[0] === 'true' ? 'On' : 'Off'}
      </PlainButton>
    );
  } else {
    field = (
      <DrawerEditableTextField
        label={label}
        editable={Boolean(editor)}
        value={value == null ? '' : String(value)}
        inputType={editor?.kind}
        onSave={editor?.save}
        copyValue={property.copyValue ?? ''}
      />
    );
  }
  return (
    <div
      data-testid='entity-rail-property-row'
      className='flex entity-rail-row items-center justify-between gap-3'
    >
      <span className='shrink-0 text-tertiary-token'>{label}</span>
      <div className='min-w-0 text-right wrap-anywhere'>
        {field}
        {pending &&
          (pending.saving ? (
            <span role='status'>Saving…</span>
          ) : (
            <div role='alert'>
              {conflict
                ? railSaveFeedback.conflict.message
                : railSaveFeedback.failure.message}{' '}
              <PlainButton type='button' onClick={() => void save(selected)}>
                {conflict
                  ? railSaveFeedback.conflict.retry
                  : railSaveFeedback.failure.retry}
              </PlainButton>
            </div>
          ))}
      </div>
    </div>
  );
}
