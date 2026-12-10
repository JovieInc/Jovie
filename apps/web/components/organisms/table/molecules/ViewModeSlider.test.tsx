import { TooltipProvider } from '@jovie/ui';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Grid3x3, LayoutList, Table2 } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ViewModeSlider, type ViewModeSliderOption } from './ViewModeSlider';

const OPTIONS: readonly ViewModeSliderOption<string>[] = [
  { value: 'grid', label: 'Grid View', icon: Grid3x3 },
  { value: 'list', label: 'List View', icon: LayoutList },
  { value: 'table', label: 'Table View', icon: Table2 },
];

function setup(
  overrides: Partial<React.ComponentProps<typeof ViewModeSlider>> = {}
) {
  const onChange = vi.fn();
  const utils = render(
    <TooltipProvider>
      <ViewModeSlider
        aria-label='Library View'
        value='grid'
        onChange={onChange}
        options={OPTIONS}
        {...overrides}
      />
    </TooltipProvider>
  );
  return { ...utils, onChange };
}

describe('ViewModeSlider', () => {
  it('renders one named radio per view mode with the active one checked', () => {
    setup();
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(screen.getByRole('radio', { name: 'Grid View' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'List View' })).not.toBeChecked();
  });

  it('reports the chosen mode when an option is clicked', async () => {
    const user = userEvent.setup();
    const { onChange } = setup();
    await user.click(screen.getByRole('radio', { name: 'Table View' }));
    expect(onChange).toHaveBeenCalledWith('table');
  });

  it('moves selection with arrow keys and wraps at the end', async () => {
    const user = userEvent.setup();
    const { onChange } = setup({ value: 'table' });
    await user.click(screen.getByRole('radio', { name: 'Table View' }));
    await user.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenLastCalledWith('grid');
    await user.keyboard('{ArrowLeft}');
    expect(onChange).toHaveBeenLastCalledWith('table');
  });

  it('jumps to the first and last option with Home and End', async () => {
    const user = userEvent.setup();
    const { onChange } = setup({ value: 'list' });
    await user.click(screen.getByRole('radio', { name: 'List View' }));
    await user.keyboard('{Home}');
    expect(onChange).toHaveBeenLastCalledWith('grid');
    await user.keyboard('{End}');
    expect(onChange).toHaveBeenLastCalledWith('table');
  });

  it('keeps the selection when an unrelated key is pressed', async () => {
    const user = userEvent.setup();
    const { onChange } = setup();
    await user.click(screen.getByRole('radio', { name: 'Grid View' }));
    onChange.mockClear();
    await user.keyboard('a');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('renders nothing selectable when no options are supplied', () => {
    setup({ options: [] });
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.getByRole('group', { name: 'Library View' })).toBeVisible();
  });

  it('has no axe violations', async () => {
    const { container } = setup();
    await expectNoA11yViolations(container);
  });
});
