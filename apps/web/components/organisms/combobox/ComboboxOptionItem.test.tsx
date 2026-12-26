import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ComboboxOptions,
  Combobox as HeadlessCombobox,
} from '@headlessui/react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { avatarBindings } from '@/tests/utils/avatar-bindings';
import { ComboboxOptionItem } from './ComboboxOptionItem';

vi.unmock('@headlessui/react');

const optionSource = readFileSync(
  path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    'ComboboxOptionItem.tsx'
  ),
  'utf8'
);

const legacyOptionStateClasses = [
  ['bg', 'accent'].join('-'),
  ['text', 'accent', 'foreground'].join('-'),
  ['text', 'indigo', '600'].join('-'),
  '<svg',
];

describe('ComboboxOptionItem', () => {
  it('keeps option states on shared menu tokens', () => {
    expect(optionSource).toContain('MENU_ITEM_BASE');
    expect(optionSource).toContain('MENU_ITEM_SELECTED');
    expect(optionSource).toContain('lucide-react');
    expect(optionSource).toContain(
      "data-testid='combobox-option-selected-indicator'"
    );

    for (const className of legacyOptionStateClasses) {
      expect(optionSource).not.toContain(className);
    }
  });

  it('keeps option IDs unique when two pickers show the same artist', () => {
    const option = { id: 'first-artist', name: 'First Artist' };
    const picker = (
      <HeadlessCombobox value={null} onChange={vi.fn()}>
        <ComboboxOptions static aria-label='Artists'>
          <ComboboxOptionItem option={option} index={0} />
        </ComboboxOptions>
      </HeadlessCombobox>
    );
    render(
      <>
        {picker}
        {picker}
      </>
    );

    const rows = screen.getAllByRole('option', { name: /First Artist/ });
    expect(rows).toHaveLength(2);
    expect(rows[0].id).not.toBe(rows[1].id);
    for (const row of rows) {
      expect(row.id).not.toBe('');
      expect(document.getElementById(row.id)).toBe(row);
    }
  });
});

it('forwards the stable person identity to avatar fallbacks', () => {
  expect(
    avatarBindings('components/organisms/combobox/ComboboxOptionItem.tsx')
  ).toEqual(['seed', 'group/muted', 'option.id']);
});
