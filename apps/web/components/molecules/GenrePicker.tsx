'use client';

import {
  CompositeField,
  HostDrawnInput,
  MENU_CHECK_SLOT,
  MENU_ITEM_BASE,
  MENU_SEARCH_FIELD_BASE,
  MENU_SEARCH_HEADER_BASE,
  MENU_SEARCH_PREFIX_BASE,
  PlainButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@jovie/ui';
import { Check, Search } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GENRE_TAXONOMY } from '@/constants/genres';
import { cn } from '@/lib/utils';
import './GenrePicker.search.css';

interface GenreOptionProps {
  readonly genre: string;
  readonly isSelected: boolean;
  readonly onToggle: (genre: string) => void;
}

const GenreOption = memo(function GenreOption({
  genre,
  isSelected,
  onToggle,
}: GenreOptionProps) {
  const handleClick = useCallback(() => {
    onToggle(genre);
  }, [onToggle, genre]);

  return (
    <PlainButton
      type='button'
      onClick={handleClick}
      className={cn(MENU_ITEM_BASE, 'w-full')}
      data-selected={isSelected ? 'true' : undefined}
      aria-pressed={isSelected}
      data-testid='genre-picker-option'
    >
      <span className='flex-1 text-left capitalize'>{genre}</span>
      <span className={MENU_CHECK_SLOT}>
        {isSelected ? <Check aria-hidden='true' /> : null}
      </span>
    </PlainButton>
  );
});

interface GenrePickerProps {
  readonly selected: string[];
  readonly onChange: (genres: string[]) => void;
  readonly maxGenres?: number;
  readonly trigger: React.ReactNode;
}

export function GenrePicker({
  selected,
  onChange,
  maxGenres = 3,
  trigger,
}: GenrePickerProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open]);

  const normalizedSearch = search.trim().toLowerCase();
  const selectedSet = useMemo(
    () => new Set(selected.map(g => g.toLowerCase())),
    [selected]
  );
  const atCap = selected.length >= maxGenres;

  const filteredGenres = useMemo(() => {
    if (!normalizedSearch) return GENRE_TAXONOMY;
    return GENRE_TAXONOMY.filter(genre => genre.includes(normalizedSearch));
  }, [normalizedSearch]);

  // Sort: selected first, then alphabetical
  const sortedGenres = useMemo(() => {
    return [...filteredGenres].sort((a, b) => {
      const aSelected = selectedSet.has(a);
      const bSelected = selectedSet.has(b);
      if (aSelected && !bSelected) return -1;
      if (!aSelected && bSelected) return 1;
      return 0;
    });
  }, [filteredGenres, selectedSet]);

  const handleToggle = useCallback(
    (genre: string) => {
      const normalized = genre.toLowerCase();
      if (selectedSet.has(normalized)) {
        onChange(selected.filter(g => g.toLowerCase() !== normalized));
      } else if (!atCap) {
        onChange([...selected, genre]);
      }
    },
    [selected, selectedSet, atCap, onChange]
  );

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) setSearch('');
  }, []);

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align='start' sideOffset={4} className='w-56'>
        <div className={cn('genre-picker-search', MENU_SEARCH_HEADER_BASE)}>
          <CompositeField
            shape='md'
            size='sm'
            surface='none'
            className={MENU_SEARCH_FIELD_BASE}
          >
            <Search className={MENU_SEARCH_PREFIX_BASE} />
            <HostDrawnInput
              ref={searchRef}
              type='text'
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder='Search genres…'
              aria-label='Search Genres'
              className='min-w-0 flex-1'
            />
          </CompositeField>
        </div>

        {atCap ? (
          <div className='border-b border-subtle px-3 py-1.5'>
            <p className='text-2xs text-tertiary-token'>
              Maximum {maxGenres} genres reached
            </p>
          </div>
        ) : null}

        <div className='max-h-64 overflow-y-auto'>
          {sortedGenres.length > 0 ? (
            sortedGenres.map(genre => (
              <GenreOption
                key={genre}
                genre={genre}
                isSelected={selectedSet.has(genre)}
                onToggle={handleToggle}
              />
            ))
          ) : (
            <p className='px-2.5 py-3 text-center text-app text-tertiary-token'>
              No matching genres
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
