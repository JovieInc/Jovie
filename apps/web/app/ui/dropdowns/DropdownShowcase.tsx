'use client';

import {
  CompositeField,
  dropdownMenuContentClasses,
  dropdownMenuContentCompactClasses,
  HostDrawnInput,
  MENU_ITEM_BASE,
  MENU_ITEM_COMPACT,
  MENU_ITEM_DESTRUCTIVE,
  MENU_LABEL_BASE,
  MENU_SEPARATOR_BASE,
  MENU_SHORTCUT_BASE,
} from '@jovie/ui';
import {
  Archive,
  ChevronRight,
  Copy,
  Edit,
  Settings,
  Star,
  Trash2,
} from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';

function MenuSection({
  label,
  children,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div className='mb-10'>
      <p className='mb-3 text-2xs font-semibold uppercase tracking-wider text-tertiary-token'>
        {label}
      </p>
      {children}
    </div>
  );
}

export function DropdownShowcase() {
  return (
    <div>
      <h1 className='mb-1 text-lg font-semibold text-primary-token'>
        Dropdown Menu
      </h1>
      <p className='mb-8 text-app text-tertiary-token'>
        Matches Linear.app — 8px radius, 4px item radius, font weight 450,
        near-white text in dark mode
      </p>

      <div className='flex flex-wrap items-start gap-10'>
        <MenuSection label='Normal (Separator + Destructive)'>
          <div
            role='menu'
            data-testid='menu-normal'
            className={dropdownMenuContentClasses}
            style={{ position: 'static', transform: 'none', width: '220px' }}
          >
            <div role='menuitem' tabIndex={0} className={MENU_ITEM_BASE}>
              <Edit />
              Edit
            </div>
            <div role='menuitem' tabIndex={0} className={MENU_ITEM_BASE}>
              <Settings />
              Settings
            </div>
            <div role='menuitem' tabIndex={0} className={MENU_ITEM_BASE}>
              <Archive />
              Archive
            </div>
            <hr className={MENU_SEPARATOR_BASE} />
            <div
              role='menuitem'
              tabIndex={0}
              className={cn(MENU_ITEM_BASE, MENU_ITEM_DESTRUCTIVE)}
            >
              <Trash2 />
              Delete
            </div>
          </div>
        </MenuSection>

        <MenuSection label='Disabled Items'>
          <div
            role='menu'
            className={dropdownMenuContentClasses}
            style={{ position: 'static', transform: 'none', width: '220px' }}
          >
            <div role='menuitem' tabIndex={0} className={MENU_ITEM_BASE}>
              <Edit />
              Edit
            </div>
            <div
              role='menuitem'
              tabIndex={-1}
              aria-disabled='true'
              data-disabled=''
              className={MENU_ITEM_BASE}
            >
              <Settings />
              Settings (disabled)
            </div>
          </div>
        </MenuSection>

        <MenuSection label='Keyboard Shortcuts'>
          <div
            role='menu'
            className={dropdownMenuContentClasses}
            style={{ position: 'static', transform: 'none', width: '220px' }}
          >
            <div role='menuitem' tabIndex={0} className={MENU_ITEM_BASE}>
              <Edit />
              Edit
              <span className={MENU_SHORTCUT_BASE}>⌘E</span>
            </div>
            <div role='menuitem' tabIndex={0} className={MENU_ITEM_BASE}>
              <Copy />
              Copy
              <span className={MENU_SHORTCUT_BASE}>⌘C</span>
            </div>
            <div role='menuitem' tabIndex={0} className={MENU_ITEM_BASE}>
              <Archive />
              Archive
              <span className={MENU_SHORTCUT_BASE}>⌘⇧A</span>
            </div>
          </div>
        </MenuSection>

        <MenuSection label='Section Labels'>
          <div
            role='menu'
            className={dropdownMenuContentClasses}
            style={{ position: 'static', transform: 'none', width: '220px' }}
          >
            <div role='none' className={MENU_LABEL_BASE}>
              Account
            </div>
            <div role='menuitem' tabIndex={0} className={MENU_ITEM_BASE}>
              <Star />
              Profile
            </div>
            <div role='menuitem' tabIndex={0} className={MENU_ITEM_BASE}>
              <Settings />
              Settings
            </div>
            <hr className={MENU_SEPARATOR_BASE} />
            <div role='none' className={MENU_LABEL_BASE}>
              Artist
            </div>
            <div role='menuitem' tabIndex={0} className={MENU_ITEM_BASE}>
              <Archive />
              Archive
            </div>
          </div>
        </MenuSection>

        <MenuSection label='Compact'>
          <div
            role='menu'
            className={dropdownMenuContentCompactClasses}
            style={{ position: 'static', transform: 'none', width: '220px' }}
          >
            <div role='menuitem' tabIndex={0} className={MENU_ITEM_COMPACT}>
              <Edit />
              Edit
            </div>
            <div role='menuitem' tabIndex={0} className={MENU_ITEM_COMPACT}>
              <Copy />
              Duplicate
            </div>
            <hr className={MENU_SEPARATOR_BASE} />
            <div
              role='menuitem'
              tabIndex={0}
              className={cn(MENU_ITEM_COMPACT, MENU_ITEM_DESTRUCTIVE)}
            >
              <Trash2 />
              Delete
            </div>
          </div>
        </MenuSection>

        <MenuSection label='Submenu'>
          <div className='flex items-start gap-1'>
            <div
              role='menu'
              className={dropdownMenuContentClasses}
              style={{ position: 'static', transform: 'none', width: '220px' }}
            >
              <div role='menuitem' tabIndex={0} className={MENU_ITEM_BASE}>
                <Edit />
                Edit
                <span className={MENU_SHORTCUT_BASE}>⌘E</span>
              </div>
              <div role='menuitem' tabIndex={0} className={MENU_ITEM_BASE}>
                <Copy />
                Duplicate
                <span className={MENU_SHORTCUT_BASE}>⌘D</span>
              </div>
              <hr className={MENU_SEPARATOR_BASE} />
              <div
                role='menuitem'
                tabIndex={0}
                className={cn(
                  MENU_ITEM_BASE,
                  'bg-surface-1 text-primary-token [&_svg]:text-primary-token'
                )}
              >
                <Settings />
                More options
                <ChevronRight className='ml-auto h-3.5 w-3.5 shrink-0' />
              </div>
            </div>
            <div
              role='menu'
              className={dropdownMenuContentClasses}
              style={{
                position: 'static',
                transform: 'none',
                width: '180px',
                marginTop: '60px',
              }}
            >
              <div role='menuitem' tabIndex={0} className={MENU_ITEM_BASE}>
                <Archive />
                Archive
              </div>
              <div role='menuitem' tabIndex={0} className={MENU_ITEM_BASE}>
                <Star />
                Favourite
              </div>
              <hr className={MENU_SEPARATOR_BASE} />
              <div
                role='menuitem'
                tabIndex={0}
                className={cn(MENU_ITEM_BASE, MENU_ITEM_DESTRUCTIVE)}
              >
                <Trash2 />
                Delete
              </div>
            </div>
          </div>
        </MenuSection>

        <MenuSection label='Searchable'>
          <SearchableMenu />
        </MenuSection>
      </div>
    </div>
  );
}

function SearchableMenu() {
  const [query, setQuery] = React.useState('');

  const allItems = [
    { label: 'Profile', icon: <Star /> },
    { label: 'Settings', icon: <Settings /> },
    { label: 'Edit', icon: <Edit /> },
    { label: 'Duplicate', icon: <Copy /> },
    { label: 'Archive', icon: <Archive /> },
  ];

  const filtered = query.trim()
    ? allItems.filter(i => i.label.toLowerCase().includes(query.toLowerCase()))
    : allItems;

  return (
    <div
      role='menu'
      className={dropdownMenuContentClasses}
      style={{ position: 'static', transform: 'none', width: '220px' }}
    >
      <div className='px-2 pb-1 pt-1 text-app text-primary-token'>
        <CompositeField shape='pill' size='sm' surface='field'>
          <svg
            className='h-3.5 w-3.5 shrink-0 text-tertiary-token'
            fill='none'
            viewBox='0 0 24 24'
            stroke='currentColor'
            strokeWidth={2}
            aria-hidden='true'
          >
            <circle cx='11' cy='11' r='8' />
            <path d='m21 21-4.35-4.35' />
          </svg>
          <HostDrawnInput
            type='text'
            aria-label='Search Menu Items'
            placeholder='Search...'
            value={query}
            onChange={e => setQuery(e.target.value)}
            className='min-w-0 flex-1'
          />
        </CompositeField>
      </div>
      {filtered.length === 0 ? (
        <div className='py-6 text-center text-app text-tertiary-token'>
          No results
        </div>
      ) : (
        filtered.map(item => (
          <div
            key={item.label}
            role='menuitem'
            tabIndex={0}
            className={MENU_ITEM_BASE}
          >
            {item.icon}
            {item.label}
          </div>
        ))
      )}
    </div>
  );
}
