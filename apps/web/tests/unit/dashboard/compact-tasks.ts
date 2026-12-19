import { fireEvent, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

export function focus(
  renderPage: () => void,
  setDesktop: (desktop: boolean) => void
) {
  it.each(['Escape', 'Back'] as const)(
    'restores the exact compact task row after closing with %s',
    close => {
      setDesktop(false);
      try {
        renderPage();
        const row = screen.getAllByTestId('mobile-task-row')[1];
        if (!row) throw new Error('Expected two compact task rows');
        row.focus();
        fireEvent.click(row);

        const back = screen.getByRole('button', { name: 'Back To Task List' });
        expect(back).toHaveFocus();
        if (close === 'Escape') fireEvent.keyDown(back, { key: 'Escape' });
        else fireEvent.click(back);
        expect(back).not.toBeInTheDocument();
        expect(row).toHaveFocus();
      } finally {
        setDesktop(true);
      }
    }
  );
}
