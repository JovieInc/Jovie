'use client';
import { PROFILE_DRAWER_MENU_ITEM_CLASS } from '@/features/profile/profile-drawer-classes';

/**
 * BookLandingPage — the smart link page for a book. Same shell as a
 * release (art, title, byline, one primary action), with a 2:3 cover and
 * stores in place of streaming services.
 */

import {
  BookOpen,
  Headphones,
  Library,
  Share2,
  TabletSmartphone,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import {
  ActionDial,
  type ActionDialOption,
} from '@/features/release/ActionDial';
import { SmartLinkPoweredByFooter } from '@/features/release/SmartLinkPagePrimitives';
import {
  SMART_LINK_HERO_TITLE_CLASS,
  SMART_LINK_MENU_ICON_CLASS,
  SmartLinkShell,
} from '@/features/release/SmartLinkShell';
import type { BookFormat, BookStoreKey } from '@/lib/book-discovery/types';
import { buildReleaseShareContext } from '@/lib/share/context';
import { postJsonBeacon } from '@/lib/tracking/json-beacon';
import { cn } from '@/lib/utils';
import {
  appendUTMParamsToUrl,
  type PartialUTMParams,
  resolveSmartLinkOutboundUtmParams,
  SMART_LINK_DEFAULT_UTM_PARAMS,
} from '@/lib/utm';
import {
  BOOK_STORE_CONFIG,
  BOOK_STORE_COOKIE,
  bookFormatLabel,
} from './book-store-config';

export interface BookLandingStore {
  readonly key: BookStoreKey;
  readonly url: string;
}

export interface BookLandingPageProps {
  readonly book: {
    readonly title: string;
    readonly subtitle: string | null;
    readonly coverUrl: string | null;
    readonly publisher: string | null;
    readonly publishedYear: string | null;
    readonly formats: readonly BookFormat[];
  };
  readonly author: {
    readonly name: string;
    readonly handle: string | null;
  };
  /** Stores in display order. The page never reorders them. */
  readonly stores: readonly BookLandingStore[];
  readonly tracking?: {
    readonly contentId: string;
    readonly smartLinkSlug?: string | null;
  };
  readonly utmParams?: PartialUTMParams;
  readonly initialMenuOpen?: boolean;
}

const ProfileDrawerShell = dynamic(() =>
  import('@/features/profile/ProfileDrawerShell').then(
    module => module.ProfileDrawerShell
  )
);
const PublicShareActionList = dynamic(() =>
  import('@/features/share/PublicShareMenu').then(
    module => module.PublicShareActionList
  )
);

const GLYPHS = {
  print: BookOpen,
  reader: TabletSmartphone,
  audio: Headphones,
  shelf: Library,
} as const;

function readRememberedStore(): string | null {
  const entry = document.cookie
    .split(';')
    .find(cookie => cookie.trim().startsWith(`${BOOK_STORE_COOKIE}=`));
  return entry ? entry.slice(entry.indexOf('=') + 1).trim() || null : null;
}

function rememberStore(key: BookStoreKey): void {
  document.cookie = `${BOOK_STORE_COOKIE}=${key}; path=/; max-age=${60 * 60 * 24 * 365}; SameSite=Lax`;
}

/** "Wiley · 2025 · Hardcover, Ebook, Audiobook" with empty parts dropped. */
export function formatBookMetaLine(
  book: Pick<
    BookLandingPageProps['book'],
    'publisher' | 'publishedYear' | 'formats'
  >
): string | null {
  const formats = book.formats.map(bookFormatLabel).join(', ');
  const parts = [book.publisher, book.publishedYear, formats].filter(
    (part): part is string => Boolean(part)
  );
  return parts.length > 0 ? parts.join(' · ') : null;
}

export function BookLandingPage({
  book,
  author,
  stores,
  tracking,
  utmParams = SMART_LINK_DEFAULT_UTM_PARAMS,
  initialMenuOpen = false,
}: Readonly<BookLandingPageProps>) {
  const [menuOpen, setMenuOpen] = useState(initialMenuOpen);
  const [menuRequested, setMenuRequested] = useState(initialMenuOpen);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareRequested, setShareRequested] = useState(false);
  const firstKey = stores[0]?.key ?? null;
  const [selectedKey, setSelectedKey] = useState<BookStoreKey | null>(firstKey);

  useLayoutEffect(() => {
    const remembered = readRememberedStore();
    setSelectedKey(stores.find(s => s.key === remembered)?.key ?? firstKey);
  }, [stores, firstKey]);

  const resolvedUtmParams = useMemo(
    () =>
      globalThis.window === undefined
        ? utmParams
        : resolveSmartLinkOutboundUtmParams(
            new URLSearchParams(globalThis.location.search),
            utmParams
          ),
    [utmParams]
  );

  const options = useMemo<ActionDialOption[]>(
    () =>
      stores.map(store => {
        const config = BOOK_STORE_CONFIG[store.key];
        const Glyph = GLYPHS[config.glyph];
        return {
          id: store.key,
          label: config.label,
          href: appendUTMParamsToUrl(store.url, resolvedUtmParams),
          icon: (
            <Glyph
              className='h-5 w-5 shrink-0'
              strokeWidth={1.75}
              aria-hidden='true'
            />
          ),
        };
      }),
    [stores, resolvedUtmParams]
  );

  const sharePathname =
    author.handle && tracking?.smartLinkSlug
      ? `/${author.handle}/${tracking.smartLinkSlug}`
      : undefined;
  const shareContext = useMemo(
    () =>
      buildReleaseShareContext({
        username: author.handle ?? 'book',
        slug: tracking?.smartLinkSlug ?? 'book',
        title: book.title,
        artistName: author.name,
        artworkUrl: book.coverUrl,
        pathname: sharePathname,
      }),
    [
      author.handle,
      author.name,
      book.coverUrl,
      book.title,
      sharePathname,
      tracking?.smartLinkSlug,
    ]
  );

  const handleSelect = useCallback(
    (id: string) => {
      const store = stores.find(s => s.key === id);
      if (!store) return;
      setSelectedKey(store.key);
      rememberStore(store.key);
    },
    [stores]
  );

  const handleActivate = useCallback(
    (id: string) => {
      const store = stores.find(s => s.key === id);
      if (!store) return;
      rememberStore(store.key);
      if (!author.handle || !tracking?.contentId) return;
      postJsonBeacon(
        '/api/track',
        {
          handle: author.handle,
          linkType: 'listen',
          target: store.key,
          source: 'link',
          context: {
            contentType: 'release',
            contentId: tracking.contentId,
            provider: store.key,
            smartLinkSlug: tracking.smartLinkSlug ?? undefined,
          },
        },
        () => {}
      );
    },
    [author.handle, stores, tracking]
  );

  const metaLine = formatBookMetaLine(book);

  return (
    <SmartLinkShell
      artworkUrl={book.coverUrl}
      artworkAlt={`${book.title} cover`}
      artworkShape='book'
      onMenuOpen={() => {
        setMenuRequested(true);
        setMenuOpen(true);
      }}
      returnHref={author.handle ? `/${author.handle}` : null}
      returnLabel={`Back to ${author.name}`}
      heroMeta={
        <div className='min-w-0 text-center' data-testid='book-landing-meta'>
          <h1 className={SMART_LINK_HERO_TITLE_CLASS}>{book.title}</h1>
          {book.subtitle ? (
            <p className='mx-auto mt-1 max-w-sm text-sm font-book leading-5 text-white/56 text-balance'>
              {book.subtitle}
            </p>
          ) : null}
          <p
            className='mt-2 text-sm font-book leading-5'
            data-testid='book-landing-byline'
          >
            {author.handle ? (
              <Link
                href={`/${author.handle}`}
                className='text-white/70 transition-colors duration-subtle hover:text-white/90'
              >
                {author.name}
              </Link>
            ) : (
              <span className='text-white/70'>{author.name}</span>
            )}
          </p>
          {metaLine ? (
            <p className='mt-1 text-xs font-book leading-4 tabular-nums text-white/60'>
              {metaLine}
            </p>
          ) : null}
        </div>
      }
    >
      <div className='relative z-10 flex min-h-0 flex-1 flex-col px-5 pt-3'>
        <p className='sr-only'>{`${book.title} by ${author.name}. Choose a store.`}</p>
        <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-hide'>
          {selectedKey && options.length > 0 ? (
            <ActionDial
              options={options}
              selectedId={selectedKey}
              onSelect={handleSelect}
              onActivate={handleActivate}
              actionLabel='Get the Book'
              groupLabel='Choose a store'
              hint='Swipe to switch. Always remembered.'
            />
          ) : (
            <div className='rounded-2xl bg-surface-1 p-5 text-center ring-1 ring-inset ring-white/[0.08]'>
              <BookOpen
                className='text-muted-foreground mx-auto h-8 w-8'
                strokeWidth={1.5}
                aria-hidden='true'
              />
              <p className='text-muted-foreground mt-2 text-sm'>
                No store links yet.
              </p>
            </div>
          )}
        </div>

        <div className='smart-link-footer-inset shrink-0'>
          <SmartLinkPoweredByFooter reportTarget={sharePathname ?? null} />
        </div>
      </div>

      {menuRequested ? (
        <ProfileDrawerShell
          open={menuOpen}
          onOpenChange={setMenuOpen}
          title='Menu'
          dataTestId='book-landing-menu-drawer'
        >
          <div className='flex flex-col'>
            <button
              type='button'
              className={cn(PROFILE_DRAWER_MENU_ITEM_CLASS, 'press')}
              onClick={() => {
                setMenuOpen(false);
                setShareRequested(true);
                setShareOpen(true);
              }}
            >
              <Share2 className={SMART_LINK_MENU_ICON_CLASS} />
              Share
            </button>
          </div>
        </ProfileDrawerShell>
      ) : null}

      {shareRequested ? (
        <ProfileDrawerShell
          open={shareOpen}
          onOpenChange={setShareOpen}
          title='Share'
          subtitle='Share this book'
        >
          <PublicShareActionList
            context={shareContext}
            onActionComplete={() => setShareOpen(false)}
          />
        </ProfileDrawerShell>
      ) : null}
    </SmartLinkShell>
  );
}
