// Drift T2.1: IconButton alias retirement — callsite migration coverage.
import { TooltipProvider } from '@jovie/ui';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { HeaderSearchAction } from './HeaderSearchAction';

describe('HeaderSearchAction', () => {
  it('opens the search field from the icon control', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <TooltipProvider>
        <HeaderSearchAction
          searchValue=''
          onSearchValueChange={onChange}
          placeholder='Search'
          ariaLabel='Search field'
          submitAriaLabel='Open search'
          tooltipLabel='Search'
        />
      </TooltipProvider>
    );
    await user.click(screen.getByRole('button', { name: 'Open search' }));
    expect(screen.getByLabelText('Search field')).toBeInTheDocument();
  });
});

describe('HeaderSearchAction accessibility', () => {
  it('has no axe violations collapsed and open', async () => {
    const collapsed = render(
      <TooltipProvider>
        <HeaderSearchAction
          searchValue=''
          onSearchValueChange={vi.fn()}
          placeholder='Search'
          ariaLabel='Search field'
          submitAriaLabel='Open search'
        />
      </TooltipProvider>
    );
    await expectNoA11yViolations(collapsed.container);
    collapsed.unmount();

    const openField = render(
      <TooltipProvider>
        <HeaderSearchAction
          searchValue='midnight'
          onSearchValueChange={vi.fn()}
          placeholder='Search'
          ariaLabel='Search field'
          submitAriaLabel='Open search'
          alwaysOpen
        />
      </TooltipProvider>
    );
    await expectNoA11yViolations(openField.container);
  });
});
