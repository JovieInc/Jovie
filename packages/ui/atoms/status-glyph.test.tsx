import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '../test-utils/a11y';
import {
  STATUS_GLYPH_STATE_SPECS,
  STATUS_GLYPH_STATES,
  StatusGlyph,
  type StatusGlyphFill,
  type StatusGlyphState,
} from './status-glyph';

const EXPECTED_FILL: Record<StatusGlyphState, StatusGlyphFill> = {
  cancelled: 'x',
  failed: 'x',
  idle: 'empty',
  pending: 'empty',
  succeeded: 'check',
  unknown: 'empty',
  working: 'dots',
  todo: 'empty',
  in_progress: 'quarter',
  in_review: 'half',
  done: 'check',
  canceled: 'x',
  blocked: 'empty',
  warning: 'full',
  success: 'check',
  error: 'x',
};

describe('StatusGlyph', () => {
  it('covers every declared state in the spec map', () => {
    expect(Object.keys(STATUS_GLYPH_STATE_SPECS).sort()).toEqual(
      [...STATUS_GLYPH_STATES].sort()
    );
  });

  it.each(STATUS_GLYPH_STATES)(
    'renders the correct glyph for state "%s"',
    state => {
      const { container } = render(<StatusGlyph state={state} />);
      const glyph = container.querySelector('[data-status-glyph]');
      expect(glyph).not.toBeNull();
      expect(glyph?.getAttribute('data-status-glyph')).toBe(state);
      expect(container.querySelector('svg')?.getAttribute('data-fill')).toBe(
        EXPECTED_FILL[state]
      );
    }
  );

  it.each(STATUS_GLYPH_STATES)(
    'exposes an aria-label for state "%s"',
    state => {
      render(<StatusGlyph state={state} />);
      const el = screen.getByRole('img');
      expect(el.getAttribute('aria-label') ?? '').not.toEqual('');
    }
  );

  it('renders no visible status word unless label is passed', () => {
    for (const state of STATUS_GLYPH_STATES) {
      const { container, unmount } = render(<StatusGlyph state={state} />);
      expect(container.textContent ?? '').toEqual('');
      unmount();
    }
  });

  it('renders the label as visible text when passed', () => {
    render(<StatusGlyph state='done' label='Live' />);
    expect(screen.getByText('Live')).toBeTruthy();
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('Live');
  });

  it('keeps red and green tones reserved for error and success', () => {
    const successStates = new Set<StatusGlyphState>([
      'error',
      'success',
      'failed',
      'succeeded',
      'done',
      'in_review',
    ]);
    for (const state of STATUS_GLYPH_STATES) {
      const tone = STATUS_GLYPH_STATE_SPECS[state].tone;
      if (successStates.has(state)) continue;
      expect(tone).not.toContain('error');
      expect(tone).not.toContain('success');
    }
    expect(STATUS_GLYPH_STATE_SPECS.error.tone).toContain('error');
    expect(STATUS_GLYPH_STATE_SPECS.success.tone).toContain('success');
  });
});

it('pulses dot-matrix working marks only while visible and preserves the status owner on completion', async () => {
  const { act } = await import('@testing-library/react');
  const { vi } = await import('vitest');
  let visibility: IntersectionObserverCallback | undefined;
  const disconnect = vi.fn();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        visibility = callback;
      }
      observe() {}
      disconnect = disconnect;
    }
  );
  try {
    const { container, rerender, unmount } = render(
      <StatusGlyph state='working' />
    );
    const owner = screen.getByRole('img');
    const pulsing = () =>
      container.querySelector('.motion-safe\\:animate-pulse');
    expect(pulsing()).toBeNull();
    act(() =>
      visibility?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver
      )
    );
    expect(pulsing()).not.toBeNull();
    act(() =>
      visibility?.(
        [{ isIntersecting: false } as IntersectionObserverEntry],
        {} as IntersectionObserver
      )
    );
    expect(pulsing()).toBeNull();
    rerender(<StatusGlyph state='succeeded' />);
    expect(screen.getByRole('img')).toBe(owner);
    expect(container.querySelectorAll('[data-fill="check"]')).toHaveLength(1);
    expect(pulsing()).toBeNull();
    expect(disconnect).toHaveBeenCalledOnce();
    unmount();
  } finally {
    vi.unstubAllGlobals();
  }
});

describe('StatusGlyph state stories', () => {
  it('uses the tooltip label as the accessible name for a failed state', () => {
    render(
      <StatusGlyph
        state='failed'
        label='Failed'
        tooltipLabel='Distributor rejected the release'
      />
    );

    const glyph = screen.getByRole('img', {
      name: 'Distributor rejected the release',
    });
    expect(glyph.querySelector('svg')).toHaveAttribute('data-fill', 'x');
    expect(screen.getByText('Failed')).toBeInTheDocument();
  });

  it('renders fractional fills for partial progress states', () => {
    render(
      <div>
        <StatusGlyph state='in_progress' />
        <StatusGlyph state='in_review' />
      </div>
    );

    expect(
      screen.getByRole('img', { name: 'In progress' }).querySelector('svg')
    ).toHaveAttribute('data-fill', 'quarter');
    expect(
      screen.getByRole('img', { name: 'In review' }).querySelector('svg')
    ).toHaveAttribute('data-fill', 'half');
  });

  it('keeps the glyph fixed beside a long visible label', () => {
    render(
      <StatusGlyph
        state='blocked'
        label='Blocked until the label approves the final master and artwork'
      />
    );

    const glyph = screen.getByRole('img', {
      name: 'Blocked until the label approves the final master and artwork',
    });
    expect(glyph.querySelector('svg')).toHaveClass('shrink-0', 'h-4', 'w-4');
  });
});

describe('StatusGlyph accessibility', () => {
  it('has no axe violations for every state, labelled glyphs and RTL labels', async () => {
    const { container } = render(
      <div>
        {STATUS_GLYPH_STATES.map(state => (
          <StatusGlyph key={state} state={state} />
        ))}
        <StatusGlyph state='working' label='Working' />
        <StatusGlyph
          state='failed'
          label='Failed'
          tooltipLabel='Distributor rejected the release'
        />
        <div dir='rtl' lang='ar'>
          <StatusGlyph state='success' label='تم النشر' />
        </div>
      </div>
    );

    await expectNoA11yViolations(container);
  });
});

describe('StatusGlyph keyboard reach', () => {
  it('stays out of the tab order by default', () => {
    render(<StatusGlyph state='failed' tooltipLabel='Distributor rejected' />);
    expect(
      screen.getByRole('img', { name: 'Distributor rejected' })
    ).not.toHaveAttribute('tabindex');
  });

  it('opens its tooltip from the keyboard when focusable', async () => {
    const user = userEvent.setup();
    render(
      <StatusGlyph
        state='failed'
        tooltipLabel='Distributor rejected'
        focusable
      />
    );
    const glyph = screen.getByRole('img', { name: 'Distributor rejected' });
    expect(glyph).toHaveAttribute('tabindex', '0');
    expect(glyph.className).toContain('focus-visible:ring-2');

    await user.tab();
    expect(glyph).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Distributor rejected'
    );
  });

  it('never enters the tab order while aria-hidden', () => {
    const { container } = render(
      <StatusGlyph state='working' focusable aria-hidden='true' />
    );
    const glyph = container.querySelector('[data-status-glyph]');
    expect(glyph).not.toHaveAttribute('tabindex');
  });

  it('has no axe violations when focusable', async () => {
    const { container } = render(
      <StatusGlyph
        state='blocked'
        tooltipLabel='Waiting on artwork'
        focusable
      />
    );
    await expectNoA11yViolations(container);
  });
});
