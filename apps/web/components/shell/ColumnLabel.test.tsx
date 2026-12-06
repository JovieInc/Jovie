import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectTertiaryNotQuaternary } from '@/tests/utils/muted-text-token';
import { ColumnLabel } from './ColumnLabel';

type Field = 'title' | 'artist' | 'index';

describe('ColumnLabel', () => {
  it('renders the column label', () => {
    render(
      <ColumnLabel<Field>
        field='title'
        label='Title'
        align='left'
        sortBy='title'
        sortDir='asc'
        onSort={() => undefined}
      />
    );
    const header = screen.getByRole('button', { name: /Title/ });
    expect(header).toBeInTheDocument();
    expect(header.className).toContain('tracking-normal');
    expect(header.className).not.toMatch(/\buppercase\b/);
  });

  it('names the sort control when the visible label is empty', () => {
    render(
      <ColumnLabel<Field>
        field='title'
        label=''
        align='left'
        sortBy='artist'
        sortDir='asc'
        onSort={vi.fn()}
      />
    );
    expect(screen.getByRole('button', { name: 'Sort column' })).toBeVisible();
  });

  it('fires onSort with the field when clicked', () => {
    const onSort = vi.fn();
    render(
      <ColumnLabel<Field>
        field='title'
        label='Title'
        align='left'
        sortBy='index'
        sortDir='asc'
        onSort={onSort}
        defaultField='index'
      />
    );
    fireEvent.click(screen.getByRole('button'));
    expect(onSort).toHaveBeenCalledWith('title');
  });

  it('paints the active column with the accent tone when sortBy matches', () => {
    render(
      <ColumnLabel<Field>
        field='title'
        label='Title'
        align='left'
        sortBy='title'
        sortDir='desc'
        onSort={() => undefined}
      />
    );
    expect(screen.getByRole('button').className).toContain('text-accent-text');
  });

  it('keeps inactive columns muted', () => {
    render(
      <ColumnLabel<Field>
        field='title'
        label='Title'
        align='left'
        sortBy='artist'
        sortDir='asc'
        onSort={() => undefined}
      />
    );
    expect(screen.getByRole('button').className).not.toContain(
      'text-accent-text'
    );
  });

  it('keeps the indicator muted when sortBy equals defaultField', () => {
    render(
      <ColumnLabel<Field>
        field='index'
        label='#'
        align='left'
        sortBy='index'
        sortDir='asc'
        onSort={() => undefined}
        defaultField='index'
      />
    );
    expect(screen.getByRole('button').className).not.toContain(
      'text-accent-text'
    );
  });
});

describe('ColumnLabel muted text token', () => {
  it('renders muted text with text-tertiary-token and no quaternary text class', () => {
    render(
      <ColumnLabel<Field>
        field='title'
        label='Title'
        align='left'
        sortBy='artist'
        sortDir='asc'
        onSort={() => undefined}
      />
    );
    expectTertiaryNotQuaternary();
  });
});
