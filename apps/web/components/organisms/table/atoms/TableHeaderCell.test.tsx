import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TableHeaderCell } from './TableHeaderCell';

function renderInTable(child: React.ReactNode) {
  return render(
    <table>
      <thead>
        <tr>{child}</tr>
      </thead>
    </table>
  );
}

describe('TableHeaderCell', () => {
  it('renders plain label when not sortable', () => {
    renderInTable(<TableHeaderCell>Title</TableHeaderCell>);
    expect(screen.getByText('Title')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('renders SortableHeaderButton when sortable + onSort', () => {
    renderInTable(
      <TableHeaderCell sortable onSort={vi.fn()}>
        Title
      </TableHeaderCell>
    );
    expect(screen.getByRole('button', { name: /Title/ })).toBeInTheDocument();
  });

  it('does not render button when sortable but onSort missing', () => {
    renderInTable(<TableHeaderCell sortable>Title</TableHeaderCell>);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('fires onSort when the sort button is clicked', () => {
    const onSort = vi.fn();
    renderInTable(
      <TableHeaderCell sortable onSort={onSort}>
        Released
      </TableHeaderCell>
    );
    fireEvent.click(screen.getByRole('button', { name: /Released/ }));
    expect(onSort).toHaveBeenCalledTimes(1);
  });

  it('applies right alignment class', () => {
    renderInTable(<TableHeaderCell align='right'>Count</TableHeaderCell>);
    const th = screen.getByRole('columnheader');
    expect(th.className).toMatch(/text-right/);
  });

  it('keeps column heading cells bounded to one line', () => {
    renderInTable(<TableHeaderCell>Title</TableHeaderCell>);
    expect(screen.getByRole('columnheader')).toHaveClass('whitespace-nowrap');
  });

  it('applies center alignment class', () => {
    renderInTable(<TableHeaderCell align='center'>Status</TableHeaderCell>);
    expect(screen.getByRole('columnheader').className).toMatch(/text-center/);
  });

  it('lets consumer tone overrides replace the canonical header tone', () => {
    renderInTable(
      <TableHeaderCell className='text-primary-token'>Title</TableHeaderCell>
    );

    const th = screen.getByRole('columnheader');
    expect(th).toHaveClass('text-primary-token');
    expect(th).not.toHaveClass('text-secondary-token');
  });

  it('passes alignment through to sortable header button chrome', () => {
    const onSort = vi.fn();
    renderInTable(
      <>
        <TableHeaderCell sortable onSort={onSort}>
          Left
        </TableHeaderCell>
        <TableHeaderCell sortable align='center' onSort={onSort}>
          Center
        </TableHeaderCell>
        <TableHeaderCell sortable align='right' onSort={onSort}>
          Right
        </TableHeaderCell>
      </>
    );

    expect(screen.getByRole('button', { name: /Left/ })).toHaveClass(
      'justify-start',
      'text-left'
    );
    expect(screen.getByRole('button', { name: /Center/ })).toHaveClass(
      'justify-center',
      'text-center'
    );
    expect(screen.getByRole('button', { name: /Right/ })).toHaveClass(
      'justify-end',
      'text-right'
    );
  });

  it('is sticky by default with top: 0', () => {
    renderInTable(<TableHeaderCell>Title</TableHeaderCell>);
    const th = screen.getByRole('columnheader');
    expect(th.className).toMatch(/sticky/);
    expect(th).toHaveClass('system-b-table-sticky-header');
    expect(th).not.toHaveClass('py-1.5');
    expect(th).toHaveStyle({ top: '0px' });
  });

  it('honors a non-zero stickyTop offset', () => {
    renderInTable(<TableHeaderCell stickyTop={48}>Title</TableHeaderCell>);
    expect(screen.getByRole('columnheader')).toHaveStyle({ top: '48px' });
  });

  it('omits sticky class when sticky=false', () => {
    renderInTable(<TableHeaderCell sticky={false}>Title</TableHeaderCell>);
    const th = screen.getByRole('columnheader');
    expect(th.className).not.toMatch(/sticky/);
    expect(th).not.toHaveClass('border-b');
    expect(th).not.toHaveAttribute('style');
  });

  it('hides on mobile when hideOnMobile=true', () => {
    renderInTable(<TableHeaderCell hideOnMobile>Desktop-only</TableHeaderCell>);
    const th = screen.getByRole('columnheader');
    expect(th.className).toMatch(/max-md:hidden/);
    expect(th.className).toMatch(/md:table-cell/);
  });

  it('renders sort indicator reflecting direction asc', () => {
    renderInTable(
      <TableHeaderCell sortable sortDirection='asc' onSort={vi.fn()}>
        Col
      </TableHeaderCell>
    );
    expect(screen.getByRole('button', { name: /Col/ })).toHaveTextContent('▴');
  });

  it('renders sort indicator reflecting direction desc', () => {
    renderInTable(
      <TableHeaderCell sortable sortDirection='desc' onSort={vi.fn()}>
        Col
      </TableHeaderCell>
    );
    expect(screen.getByRole('button', { name: /Col/ })).toHaveTextContent('▾');
  });

  it('renders neutral sort indicator when sortDirection=null', () => {
    renderInTable(
      <TableHeaderCell sortable sortDirection={null} onSort={vi.fn()}>
        Col
      </TableHeaderCell>
    );
    expect(screen.getByRole('button', { name: /Col/ })).toHaveTextContent('⇅');
  });

  it('sort button is focusable (native button, keyboard-reachable)', () => {
    renderInTable(
      <TableHeaderCell sortable onSort={vi.fn()}>
        Col
      </TableHeaderCell>
    );
    const btn = screen.getByRole('button', { name: /Col/ });
    btn.focus();
    expect(document.activeElement).toBe(btn);
  });
});
