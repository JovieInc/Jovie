import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  createOvieListTableColumns,
  OvieListSuggestionsCaption,
} from './ovie-list-table-columns';

describe('ovie-list-table-columns', () => {
  it('defines creator and optional list columns', () => {
    const columns = createOvieListTableColumns(
      { busy: false, onRate: vi.fn(), onFavorite: vi.fn() },
      { showListName: true }
    );
    expect(columns.map(column => column.id)).toEqual([
      'person',
      'list',
      'actions',
    ]);

    const withoutList = createOvieListTableColumns(
      { busy: false, onRate: vi.fn(), onFavorite: vi.fn() },
      { showListName: false }
    );
    expect(withoutList.map(column => column.id)).toEqual(['person', 'actions']);
  });

  it('renders the suggestions section caption', () => {
    render(
      <OvieListSuggestionsCaption>Pending adds</OvieListSuggestionsCaption>
    );
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(
      'Pending adds'
    );
  });
});
