// Drift T2.1: IconButton alias retirement — fade prop coverage.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '../test-utils/a11y';

import { IconButton } from './icon-button';
import {
  ICON_BUTTON_SIZE_NAMES,
  ICON_BUTTON_VARIANT_NAMES,
} from './icon-button-contract';

describe('IconButton', () => {
  it('renders an accessible icon-only button from the canonical contract', () => {
    render(
      <IconButton ariaLabel='Open menu'>
        <svg aria-hidden='true' />
      </IconButton>
    );

    const button = screen.getByRole('button', { name: 'Open menu' });
    expect(button).toBeInTheDocument();
    expect(button).toHaveAttribute('type', 'button');
  });

  it('defaults to the ghost lg contract', () => {
    render(
      <IconButton ariaLabel='Default'>
        <svg aria-hidden='true' />
      </IconButton>
    );

    const button = screen.getByRole('button', { name: 'Default' });
    expect(button).toHaveAttribute('data-size', 'icon-lg');
    expect(button.className).toContain('h-10');
    expect(button.className).toContain('w-10');
  });

  it('maps every contract size onto a base Button icon size', () => {
    const expectedButtonSize: Record<string, string> = {
      xs: 'icon-xs',
      sm: 'icon-sm',
      md: 'icon-md',
      lg: 'icon-lg',
      xl: 'icon-xl',
    };

    for (const size of ICON_BUTTON_SIZE_NAMES) {
      const { unmount } = render(
        <IconButton ariaLabel={`Size ${size}`} size={size}>
          <svg aria-hidden='true' />
        </IconButton>
      );
      const button = screen.getByRole('button', { name: `Size ${size}` });
      expect(button).toHaveAttribute('data-size', expectedButtonSize[size]);
      unmount();
    }
  });

  it('renders quiet icon variants with a transparent border and background at rest', () => {
    // Back/menu chrome on public pages is ghost at rest: chrome appears only
    // on hover, focus-visible and pressed (Tim, 2026-10-25).
    for (const variant of ['ghost', 'secondary'] as const) {
      render(
        <IconButton ariaLabel={`Rest ${variant}`} variant={variant} size='md'>
          <svg aria-hidden='true' />
        </IconButton>
      );
      const rest = screen
        .getByRole('button', { name: `Rest ${variant}` })
        .className.split(/\s+/)
        .filter(token => !/^(hover|focus-visible|active|focus):/.test(token));
      expect(rest, `${variant} background`).toContain('bg-transparent');
      expect(rest, `${variant} border`).toContain('border-transparent');
      expect(
        rest.some(token => /^bg-(surface|icon-button|black|white)/.test(token)),
        `${variant} must not paint a rest background`
      ).toBe(false);
      expect(rest, `${variant} 44px hit target`).toContain('before:h-11');
    }
  });

  it('keeps the 44px hit target pseudo-element below the xl size', () => {
    for (const size of ICON_BUTTON_SIZE_NAMES) {
      const { unmount } = render(
        <IconButton ariaLabel={`Hit ${size}`} size={size}>
          <svg aria-hidden='true' />
        </IconButton>
      );
      const button = screen.getByRole('button', { name: `Hit ${size}` });
      if (size === 'xl') {
        // 44px container satisfies the hit target by construction.
        expect(button.className).toContain('h-11');
      } else {
        expect(button.className).toContain('before:h-11');
        expect(button.className).toContain('before:w-11');
      }
      unmount();
    }
  });

  it('keeps compact circular chrome overflow-visible for the hit container', () => {
    render(
      <IconButton
        ariaLabel='Compact surface action'
        size='md'
        variant='surface'
      >
        <svg aria-hidden='true' />
      </IconButton>
    );

    const button = screen.getByRole('button', {
      name: 'Compact surface action',
    });
    expect(button.className).toContain('overflow-visible');
    expect(button.className).toContain('before:h-11');
    expect(button.className).toContain('before:w-11');
  });

  it('keeps secondary controls unfilled at rest with circular interaction states', () => {
    render(
      <IconButton ariaLabel='Secondary action' size='md' variant='secondary'>
        <svg aria-hidden='true' />
      </IconButton>
    );

    const button = screen.getByRole('button', { name: 'Secondary action' });
    expect(button).toHaveAttribute('data-variant', 'ghost');
    expect(button.className).toContain('rounded-full');
    expect(button.className).toContain('border-transparent');
    expect(button.className).toContain('bg-transparent');
    expect(button.className).toContain('overflow-visible');
    expect(button.className).toContain('shadow-none');
    expect(button.className).toContain('hover:bg-interactive-hover');
    expect(button.className).toContain('focus-visible:bg-interactive-hover');
    expect(button.className).toContain('active:bg-interactive-active');
    expect(button.className).not.toContain('bg-surface-2');
    expect(button.className).not.toContain('shadow-sm');
    expect(button.className).toContain('before:h-11');
    expect(button.className).toContain('before:w-11');
  });

  it('preserves secondary geometry and state semantics when disabled or loading', () => {
    const { rerender } = render(
      <IconButton
        ariaLabel='Secondary state'
        disabled
        size='md'
        variant='secondary'
      >
        <svg aria-hidden='true' />
      </IconButton>
    );

    const disabledButton = screen.getByRole('button', {
      name: 'Secondary state',
    });
    expect(disabledButton).toBeDisabled();
    expect(disabledButton).toHaveAttribute('data-state', 'disabled');
    expect(disabledButton).toHaveAttribute('aria-disabled', 'true');
    expect(disabledButton.className).toContain(
      'disabled:opacity-[var(--state-disabled-opacity)]'
    );
    expect(disabledButton.className).toContain('h-8');
    expect(disabledButton.className).toContain('w-8');
    expect(disabledButton.className).toContain('before:h-11');
    expect(disabledButton.className).toContain('before:w-11');

    rerender(
      <IconButton
        ariaLabel='Secondary state'
        loading
        size='md'
        variant='secondary'
      >
        <svg aria-hidden='true' data-testid='secondary-glyph' />
      </IconButton>
    );

    const loadingButton = screen.getByRole('button', {
      name: 'Secondary state',
    });
    // Loading keeps focus: aria-disabled blocks activation, not native disabled.
    expect(loadingButton).not.toBeDisabled();
    expect(loadingButton).toHaveAttribute('aria-disabled', 'true');
    expect(loadingButton).toHaveAttribute('data-state', 'loading');
    expect(loadingButton).toHaveAttribute('aria-busy', 'true');
    expect(loadingButton.className).toContain('h-8');
    expect(loadingButton.className).toContain('w-8');
    expect(loadingButton.className).toContain('before:h-11');
    expect(loadingButton.className).toContain('before:w-11');
    expect(screen.getByTestId('secondary-glyph').parentElement).toHaveClass(
      'opacity-0'
    );
    expect(screen.getByLabelText('Loading').parentElement).toHaveClass(
      'absolute'
    );
  });

  it('shares one focus ring and reduced-motion policy across all variants', () => {
    for (const variant of ICON_BUTTON_VARIANT_NAMES) {
      const { unmount } = render(
        <IconButton ariaLabel={`${variant} action`} variant={variant}>
          <svg aria-hidden='true' />
        </IconButton>
      );
      const button = screen.getByRole('button', {
        name: `${variant} action`,
      });
      expect(button).toHaveClass('focus-visible:ring-focus');
      expect(button).not.toHaveClass('focus-visible:ring-focus/55');
      expect(button).toHaveClass('press');
      expect(button.className).not.toContain('focus-visible:ring-ring');
      expect(button.className).not.toContain('focus-visible:ring-focus/16');
      unmount();
    }
  });

  it('accepts aria-label as an alternative to ariaLabel', () => {
    render(
      <IconButton aria-label='Close'>
        <svg aria-hidden='true' />
      </IconButton>
    );
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });

  it('falls back to aria-label when ariaLabel is blank and trims the label', () => {
    render(
      <IconButton ariaLabel='   ' aria-label='  Close menu  '>
        <svg aria-hidden='true' />
      </IconButton>
    );

    expect(screen.getByRole('button', { name: 'Close menu' })).toHaveAttribute(
      'aria-label',
      'Close menu'
    );
  });

  it('keeps destructive color on top of quiet secondary chrome', () => {
    render(
      <IconButton
        ariaLabel='Delete row'
        destructive
        size='lg'
        variant='secondary'
      >
        <svg aria-hidden='true' />
      </IconButton>
    );

    const button = screen.getByRole('button', { name: 'Delete row' });
    expect(button).toHaveAttribute('data-destructive', 'true');
    expect(button).toHaveAttribute('data-size', 'icon-lg');
    expect(button.className).toContain('text-error');
    expect(button.className).toContain('hover:bg-error-subtle');
    expect(button.className).toContain('overflow-visible');
    expect(button.className).toContain('before:h-11');
    expect(button.className).toContain('rounded-full');
    expect(button.className).not.toContain('text-secondary-token');
  });

  it('uses the shared subtle motion contract for circular chrome', () => {
    render(
      <IconButton ariaLabel='Surface action' variant='surface'>
        <svg aria-hidden='true' />
      </IconButton>
    );
    const button = screen.getByRole('button');

    expect(button).toHaveClass('press');
    expect(button.className).not.toContain('duration-subtle');
    expect(button.className).not.toContain('ease-out');
  });

  it('projects frosted through Button glass variants', () => {
    render(
      <IconButton ariaLabel='Frosted action' variant='frosted'>
        <svg aria-hidden='true' />
      </IconButton>
    );

    const button = screen.getByRole('button', { name: 'Frosted action' });
    expect(button).toHaveAttribute('data-variant', 'frosted');
    expect(button.className).toContain('bg-icon-button-frosted');
    expect(button.className).toContain('hover:bg-icon-button-frosted-hover');
    expect(button.className).toContain('backdrop-blur-sm');
    expect(button.className).not.toMatch(/bg-\[/);
  });

  it('uses shared quiet-control elevation for pearl interaction depth', () => {
    render(
      <IconButton ariaLabel='Quiet pearl action' variant='pearlQuiet'>
        <svg aria-hidden='true' />
      </IconButton>
    );

    const button = screen.getByRole('button', {
      name: 'Quiet pearl action',
    });
    expect(button.className).toContain(
      'hover:bg-icon-button-pearl-quiet-hover'
    );
    expect(button.className).toContain(
      'focus-visible:bg-icon-button-pearl-quiet-focus'
    );
    expect(button.className).toContain('hover:shadow-sm');
    expect(button.className).toContain('focus-visible:shadow-sm');
    expect(button.className).not.toContain('profile-pearl-shadow');
    expect(button.className).not.toMatch(/bg-\[/);
    expect(button.className).not.toMatch(/(?:hover|focus-visible):shadow-\[/);
  });
});

describe('IconButton destructive contrast (JOV-8873)', () => {
  it('uses the AA error text token for destructive icons', () => {
    render(
      <IconButton ariaLabel='Delete item' destructive>
        <svg aria-hidden='true' />
      </IconButton>
    );
    const button = screen.getByRole('button', { name: 'Delete item' });
    expect(button).toHaveClass('text-error-text');
    expect(button).not.toHaveClass('text-error');
  });
});

describe('IconButton interaction', () => {
  it('activates on click, Enter and Space', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <IconButton ariaLabel='Share profile' onClick={onClick}>
        <svg aria-hidden='true' />
      </IconButton>
    );

    const button = screen.getByRole('button', { name: 'Share profile' });
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);

    button.focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(onClick).toHaveBeenCalledTimes(3);
  });

  it('does not activate while disabled or loading', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <>
        <IconButton ariaLabel='Disabled share' disabled onClick={onClick}>
          <svg aria-hidden='true' />
        </IconButton>
        <IconButton ariaLabel='Loading share' loading onClick={onClick}>
          <svg aria-hidden='true' />
        </IconButton>
      </>
    );

    await user.click(screen.getByRole('button', { name: 'Disabled share' }));
    await user.click(screen.getByRole('button', { name: /Loading share/ }));
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('IconButton accessibility', () => {
  it('has no axe violations across variants, error, loading and RTL states', async () => {
    const { container } = render(
      <div>
        {ICON_BUTTON_VARIANT_NAMES.map(variant => (
          <IconButton
            key={variant}
            ariaLabel={`${variant} action`}
            variant={variant}
          >
            <svg aria-hidden='true' />
          </IconButton>
        ))}
        <IconButton ariaLabel='Retry upload' destructive>
          <svg aria-hidden='true' />
        </IconButton>
        <IconButton ariaLabel='Saving' loading>
          <svg aria-hidden='true' />
        </IconButton>
        <div dir='rtl'>
          <IconButton ariaLabel='مشاركة'>
            <svg aria-hidden='true' />
          </IconButton>
        </div>
      </div>
    );
    await expectNoA11yViolations(container);
  });
});

describe('IconButton accessible name', () => {
  it('takes its name from aria-labelledby', () => {
    render(
      <>
        <span id='icon-button-name'>Archive release</span>
        <IconButton aria-labelledby='icon-button-name'>
          <svg aria-hidden='true' />
        </IconButton>
      </>
    );
    expect(
      screen.getByRole('button', { name: 'Archive release' })
    ).toBeInTheDocument();
  });

  it('falls back to aria-label when the ariaLabel alias is blank', () => {
    render(
      <IconButton ariaLabel='  ' aria-label='Close panel'>
        <svg aria-hidden='true' />
      </IconButton>
    );
    expect(
      screen.getByRole('button', { name: 'Close panel' })
    ).toBeInTheDocument();
  });

  it('reveals row actions on keyboard focus, expansion and no-hover inputs', () => {
    render(
      <IconButton ariaLabel='Row actions' fade='row'>
        <svg aria-hidden='true' />
      </IconButton>
    );
    const button = screen.getByRole('button', { name: 'Row actions' });
    expect(button).toHaveClass(
      'group-has-focus-visible/row:opacity-100',
      'aria-expanded:opacity-100',
      '[@media(hover:none)]:opacity-100'
    );
    expect(button).not.toHaveClass('group-focus-within:opacity-100');
  });

  it('applies contract fade modifiers via the fade prop', () => {
    const { rerender } = render(
      <IconButton ariaLabel='Fade parent' fade='parent'>
        <svg aria-hidden='true' />
      </IconButton>
    );
    expect(
      screen.getByRole('button', { name: 'Fade parent' }).className
    ).toContain('opacity-0');

    rerender(
      <IconButton ariaLabel='Fade visible' fade='visible'>
        <svg aria-hidden='true' />
      </IconButton>
    );
    expect(
      screen.getByRole('button', { name: 'Fade visible' }).className
    ).toContain('opacity-60');
  });
});

describe('IconButton press', () => {
  it('presses on every variant and skips static', () => {
    for (const variant of ['quiet', 'surface', 'control', 'inline'] as const) {
      const { unmount } = render(
        <IconButton ariaLabel={`${variant} press`} variant={variant}>
          <svg aria-hidden='true' />
        </IconButton>
      );
      expect(
        screen.getByRole('button', { name: `${variant} press` })
      ).toHaveClass('press');
      unmount();
    }
    render(
      <IconButton ariaLabel='static press' static>
        <svg aria-hidden='true' />
      </IconButton>
    );
    expect(
      screen.getByRole('button', { name: 'static press' })
    ).toHaveAttribute('data-static', 'true');
  });
});
