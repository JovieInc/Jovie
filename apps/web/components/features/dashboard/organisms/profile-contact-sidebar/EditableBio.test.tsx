import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { EditableBio } from './EditableBio';

const songBio = 'Low Harbour’s records include Tin Weather and Night Bus Home.';

describe('EditableBio', () => {
  it('starts from the sentence and saves only a real change', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = render(
      <EditableBio value={null} suggestion={songBio} onChange={onChange} />
    );
    expect(screen.getByText(/Jovie wrote this from your songs/)).toBeVisible();
    await expectNoA11yViolations(container);

    await user.click(screen.getByRole('button', { name: /Edit Bio/ }));
    const field = screen.getByRole('textbox', { name: 'Bio' });
    expect(field).toHaveValue(songBio);
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(onChange).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /Edit Bio/ }));
    fireEvent.blur(screen.getByRole('textbox', { name: 'Bio' }));
    expect(onChange).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /Edit Bio/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Bio' }), {
      target: { value: ' We are Low Harbour. ' },
    });
    fireEvent.blur(screen.getByRole('textbox', { name: 'Bio' }));
    expect(onChange).toHaveBeenCalledWith('We are Low Harbour.');
  });

  it('lets the artist empty it', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <EditableBio value={null} suggestion={songBio} onChange={onChange} />
    );
    await user.click(screen.getByRole('button', { name: /Edit Bio/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Bio' }), {
      target: { value: '' },
    });
    fireEvent.blur(screen.getByRole('textbox', { name: 'Bio' }));
    expect(onChange).toHaveBeenCalledWith('');
  });

  it('never stands in for the artist’s own bio', () => {
    render(
      <EditableBio value='Mine.' suggestion={songBio} onChange={vi.fn()} />
    );
    expect(screen.getByText('Mine.')).toBeVisible();
    expect(screen.queryByText(songBio)).toBeNull();
    expect(screen.queryByText(/Jovie wrote this/)).toBeNull();
  });

  it('invites a bio when there is nothing to show', () => {
    render(<EditableBio value={null} onChange={vi.fn()} />);
    expect(screen.getByText('Click to add a bio…')).toBeVisible();
  });
});
