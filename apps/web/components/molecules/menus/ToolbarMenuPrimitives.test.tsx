import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  MENU_ITEM_BASE,
} from '@jovie/ui';
import { render, screen } from '@testing-library/react';
import { Circle } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { ToolbarMenuRow } from './ToolbarMenuPrimitives';

const toolbarMenuPrimitivesPath = resolve(
  __dirname,
  './ToolbarMenuPrimitives.tsx'
);
const designSystemPath = resolve(__dirname, '../../../styles/system-b-app.css');

const rawVisualRecipes = [
  /color-mix\(/,
  /shadow-\[/,
  /backdrop-blur/,
  /rounded-\[[^\]]+\]/,
  /border-\[[^\]]+\]/,
  /bg-\[[^\]]+\]/,
  /text-\[[^\]]+\]/,
  /font-\[[^\]]+\]/,
  /duration-\d+/,
  /leading-\d+/,
  /\b(?:min-h|min-w|h|w|px|py|p)-\[[^\]]+\]/,
] as const;

describe('ToolbarMenuPrimitives', () => {
  it('keeps toolbar chrome in the shared menu atoms', () => {
    const source = readFileSync(toolbarMenuPrimitivesPath, 'utf8');
    const designSystem = readFileSync(designSystemPath, 'utf8');
    const offenders = rawVisualRecipes
      .filter(pattern => pattern.test(source))
      .map(pattern => pattern.toString());

    expect(
      offenders,
      `ToolbarMenuPrimitives leaked raw visual recipes: ${offenders.join(', ')}`
    ).toEqual([]);

    expect(source).not.toContain('system-b-toolbar-menu-');
    expect(designSystem).not.toContain('system-b-toolbar-menu-');
  });

  it('renders leading, label, and trailing slots with stable data hooks', () => {
    render(
      <div data-testid='row'>
        <ToolbarMenuRow
          leadingVisual={<Circle aria-hidden='true' className='h-3 w-3' />}
          label='Status'
          trailingVisual={<span>2</span>}
        />
      </div>
    );

    const row = screen.getByTestId('row');

    expect(row.querySelector('[data-menu-leading]')).toBeTruthy();
    expect(row).toHaveTextContent('Status');
    expect(row.querySelector('[data-menu-trailing]')).toHaveTextContent('2');
  });

  it('marks selected menu items with a stable selected contract', () => {
    render(
      <DropdownMenu open>
        <DropdownMenuContent>
          <DropdownMenuRadioGroup value='done'>
            <DropdownMenuRadioItem value='done'>
              Done <span data-menu-trailing>3</span>
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    );

    const row = screen.getByRole('menuitemradio', { checked: true });

    expect(row).toHaveAttribute('aria-checked', 'true');
    expect(row?.querySelector('[data-menu-trailing]')).toHaveTextContent('3');
    expect(row?.querySelector('svg')).toBeTruthy();
  });

  it('keeps disabled long-label rows on the same stable row contract', () => {
    render(
      <DropdownMenu open>
        <DropdownMenuContent>
          <DropdownMenuRadioGroup>
            <DropdownMenuRadioItem value='long' disabled>
              <span className='truncate'>
                A very long toolbar menu label that should truncate without
                changing row geometry
              </span>
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    );

    const row = screen
      .getByText(/A very long toolbar menu label/)
      .closest('[role=menuitemradio]');

    expect(row).toHaveAttribute('data-disabled');
    expect(row).toHaveClass(MENU_ITEM_BASE);
    expect(row?.querySelector('.truncate')).toHaveTextContent(
      /A very long toolbar menu label/
    );
  });
});
