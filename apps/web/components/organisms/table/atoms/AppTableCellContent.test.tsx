import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  AppTableCellContent,
  AppTableMediaCell,
  AppTableNumericCell,
  AppTableTextCell,
} from './AppTableCellContent';
import { APP_TABLE_MEDIA_SIZE } from './app-table-row';

describe('AppTableCellContent', () => {
  it('uses the shared flex center host', () => {
    const { container } = render(
      <AppTableCellContent>Title</AppTableCellContent>
    );
    const host = container.firstElementChild;
    expect(host).toHaveAttribute('data-table-cell-content', 'stable');
    expect(host).toHaveAttribute('data-app-table-cell', 'content');
    expect(host).toHaveClass('flex', 'items-center');
  });

  it('sizes media boxes to the dense token', () => {
    const { container } = render(
      <AppTableMediaCell size={APP_TABLE_MEDIA_SIZE.dense} />
    );
    const host = container.firstElementChild as HTMLElement;
    expect(host.style.width).toBe('24px');
    expect(host.style.height).toBe('24px');
    expect(host).toHaveAttribute('data-app-table-cell', 'media');
  });

  it('copies on ⌘/Ctrl-click and still bubbles for row select', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const clipboard = { writeText };
    vi.stubGlobal('navigator', { clipboard });
    const parentClick = vi.fn();

    render(
      <table>
        <tbody>
          <tr onClick={parentClick}>
            <td>
              <AppTableTextCell copyValue='Take Me Over' copyLabel='Title'>
                Take Me Over
              </AppTableTextCell>
            </td>
          </tr>
        </tbody>
      </table>
    );

    const button = screen.getByRole('button', { name: /Copy Title/i });
    fireEvent.click(button);
    expect(writeText).not.toHaveBeenCalled();
    expect(parentClick).toHaveBeenCalledTimes(1);

    fireEvent.click(button, { metaKey: true });
    expect(writeText).toHaveBeenCalledWith('Take Me Over');
    expect(parentClick).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it('right-aligns numeric cells with tabular nums', () => {
    render(<AppTableNumericCell>20:01</AppTableNumericCell>);
    const cell = screen.getByText('20:01');
    expect(cell).toHaveClass('text-right', 'tabular-nums');
    expect(cell).toHaveAttribute('data-app-table-cell', 'numeric');
  });

  it('keeps numeric copying separate from ordinary row activation', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const onRowClick = vi.fn();
    render(
      <table>
        <tbody>
          <tr onClick={onRowClick}>
            <td>
              <AppTableNumericCell copyValue='3:34' copyLabel='Duration'>
                3:34
              </AppTableNumericCell>
            </td>
          </tr>
        </tbody>
      </table>
    );
    const button = screen.getByRole('button', { name: /^Copy Duration/ });
    fireEvent.click(button);
    expect(writeText).not.toHaveBeenCalled();
    expect(onRowClick).toHaveBeenCalledTimes(1);
    fireEvent.click(button, { ctrlKey: true });
    expect(writeText).toHaveBeenCalledWith('3:34');
    expect(onRowClick).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });
});
