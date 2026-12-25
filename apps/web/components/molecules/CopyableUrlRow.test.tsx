import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { CopyableUrlRow } from './CopyableUrlRow';

describe('CopyableUrlRow', () => {
  it('delegates artist copy without displaying a credential', () => {
    const onCopy = vi.fn().mockResolvedValue(undefined);
    render(<CopyableUrlRow url='https://jov.ie/finch/song' onCopy={onCopy} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(onCopy).toHaveBeenCalledOnce();
    expect(screen.getByText(/finch\/song/)).not.toHaveTextContent('key=');
  });
  it('offers Copy and Open by default', () => {
    render(<CopyableUrlRow url='https://jov.ie/tim/song' />);
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Open link' })).toBeVisible();
  });

  it('can drop Open when the surface already links to the page', () => {
    render(<CopyableUrlRow url='https://jov.ie/tim/song' showOpen={false} />);
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Open link' })).toBeNull();
  });

  it('has no axe violations with its copy and open actions', async () => {
    const { container } = render(
      <CopyableUrlRow url='https://jov.ie/tim' displayValue='jov.ie/tim' />
    );
    expect(screen.getByText('jov.ie/tim')).toBeVisible();
    await expectNoA11yViolations(container);
  });
});
