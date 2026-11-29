import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ErrorDetails } from './ErrorDetails';

describe('ErrorDetails', () => {
  it('renders the error id and a sentence-case copy action', () => {
    render(
      <ErrorDetails
        error={Object.assign(new Error('Request timed out'), {
          digest: 'dashboard-timeout',
        })}
      />
    );

    expect(screen.getByText('Error ID: dashboard-timeout')).toBeInTheDocument();
    const copyButton = screen.getByRole('button', {
      name: 'Copy error details to clipboard',
    });
    expect(copyButton).toHaveTextContent('Copy error details');
  });

  it('copies the assembled error details to the clipboard', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <ErrorDetails
        error={Object.assign(new Error('Request timed out'), {
          digest: 'dashboard-timeout',
        })}
      />
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Copy error details to clipboard' })
    );

    expect(writeText).toHaveBeenCalledOnce();
    expect(writeText.mock.calls[0][0]).toContain('Error ID: dashboard-timeout');
  });

  it('keeps the collapsible disclosure closed until toggled', () => {
    render(
      <ErrorDetails
        error={Object.assign(new Error('Request timed out'), {
          digest: 'dashboard-timeout',
        })}
        collapsible
      />
    );

    const summary = screen.getByText('Error details');
    const details = summary.closest('details');
    expect(details).not.toHaveAttribute('open');

    fireEvent.click(summary);
    expect(details).toHaveAttribute('open');
  });

  it('renders the copy action on the design-system PlainButton', () => {
    render(<ErrorDetails />);

    expect(
      screen.getByRole('button', { name: 'Copy error details to clipboard' })
    ).toHaveAttribute('data-slot', 'plain-button');
  });
});

describe('ErrorDetails muted text token', () => {
  it('renders muted text with text-tertiary-token and no quaternary text class', () => {
    render(
      <ErrorDetails
        error={Object.assign(new Error('Request timed out'), {
          digest: 'dashboard-timeout',
        })}
      />
    );
    const classes = Array.from(document.body.querySelectorAll('*')).flatMap(
      el => Array.from(el.classList)
    );
    expect(
      classes.some(c =>
        /^(?:[\w-]+:|\[[^\]]+\]:)*text-tertiary-token(?:\/\d+)?$/.test(c)
      )
    ).toBe(true);
    expect(classes.filter(c => c.includes('text-quaternary-token'))).toEqual(
      []
    );
  });
});
