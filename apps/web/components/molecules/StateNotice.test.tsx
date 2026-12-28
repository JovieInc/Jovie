import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { StateNotice } from './StateNotice';

describe('StateNotice', () => {
  it.each(['row', 'bar', 'panel', 'fan'] as const)(
    'says the state and runs its action as a %s',
    async shape => {
      const act = vi.fn();
      const { container } = render(
        <StateNotice
          state='card-failed'
          shape={shape}
          title='Your card didn’t go through'
          detail='Pro is off until it does'
          action={{ label: 'Update Card', onClick: act }}
          quiet={{ label: 'Receipts', href: '/billing' }}
        />
      );

      expect(screen.getByRole('status')).toHaveTextContent(
        'Your card didn’t go throughPro is off until it does'
      );
      await userEvent.click(
        screen.getByRole('button', { name: 'Update Card' })
      );
      expect(act).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('link', { name: 'Receipts' })).toHaveAttribute(
        'href',
        '/billing'
      );
      await expectNoA11yViolations(container);
    }
  );

  it('announces an urgent failure at once', () => {
    render(<StateNotice state='upload' title='Too big' urgent />);
    expect(screen.getByRole('alert')).toHaveTextContent('Too big');
  });

  it('shows a real count and never invents one', () => {
    const { rerender } = render(
      <StateNotice
        state='music-importing'
        title='Bringing in your music'
        progress={{ done: 12, total: 48 }}
      />
    );
    expect(screen.getByText('12 of 48')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '25'
    );

    rerender(
      <StateNotice
        state='music-importing'
        title='Bringing in your music'
        progress
      />
    );
    expect(screen.queryByText(/ of /)).not.toBeInTheDocument();
    expect(screen.getByRole('progressbar')).not.toHaveAttribute(
      'aria-valuenow'
    );
  });
});
