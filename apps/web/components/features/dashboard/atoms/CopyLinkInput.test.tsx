import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { CopyLinkInput } from './CopyLinkInput';

describe('CopyLinkInput', () => {
  it('shows the URL in a read-only field and copies it', async () => {
    const user = userEvent.setup();
    const { container } = render(<CopyLinkInput url='https://jov.ie/tim' />);

    const field = screen.getByLabelText('URL To Copy');
    expect(field).toHaveValue('https://jov.ie/tim');
    expect(field).toHaveAttribute('readOnly');

    await user.click(screen.getByRole('button', { name: 'Copy to clipboard' }));

    expect(await navigator.clipboard.readText()).toBe('https://jov.ie/tim');
    expect(
      screen.getByRole('button', { name: 'Copied to clipboard' })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('shows the display value while copying the full URL', async () => {
    const user = userEvent.setup();
    render(
      <CopyLinkInput
        url='https://jov.ie/tim?utm_source=share'
        displayValue='jov.ie/tim'
      />
    );

    expect(screen.getByLabelText('URL To Copy')).toHaveValue('jov.ie/tim');
    await user.click(screen.getByRole('button', { name: 'Copy to clipboard' }));

    expect(await navigator.clipboard.readText()).toBe(
      'https://jov.ie/tim?utm_source=share'
    );
  });
});
