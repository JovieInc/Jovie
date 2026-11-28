import { toIsbn13 } from './isbn';
import type {
  BookCandidate,
  BookSourceQuery,
  BookSourceResult,
  BookSources,
} from './types';

/**
 * Public, keyless catalog sources for books. Each parser is pure and takes
 * the provider's JSON as-is, so recorded responses replay in tests.
 */

const TIMEOUT_MS = 6_000;

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function rows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.flatMap(item => {
        const row = record(item);
        return row ? [row] : [];
      })
    : [];
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.flatMap(item => {
        const s = text(item);
        return s ? [s] : [];
      })
    : [];
}

function httpsUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.replace(/^http:\/\//, 'https://'));
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function uniqueIsbn13s(values: readonly (string | null)[]): string[] {
  return [...new Set(values.map(toIsbn13).filter((v): v is string => !!v))];
}

/** Strips HTML Apple and Google sometimes put in descriptions. */
function plainDescription(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  return (
    raw
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim() || null
  );
}

/** Google Books `volumes` response → candidates. */
export function parseGoogleBooksVolumes(payload: unknown): BookCandidate[] {
  return rows(record(payload)?.items).flatMap(item => {
    const id = text(item.id);
    const info = record(item.volumeInfo);
    const title = text(info?.title);
    if (!id || !info || !title) return [];
    const sale = record(item.saleInfo);
    const isEbook = sale?.isEbook === true;
    const forSale = sale?.saleability === 'FOR_SALE';
    const images = record(info.imageLinks);
    const thumbnail = httpsUrl(
      text(images?.extraLarge) ??
        text(images?.large) ??
        text(images?.medium) ??
        text(images?.thumbnail)
    );
    const identifiers = rows(info.industryIdentifiers).map(row =>
      text(row.identifier)
    );
    return [
      {
        source: 'google_books' as const,
        sourceId: id,
        title,
        subtitle: text(info.subtitle),
        authors: strings(info.authors),
        publisher: text(info.publisher),
        publishedDate: text(info.publishedDate),
        description: plainDescription(info.description),
        isbn13s: uniqueIsbn13s(identifiers),
        // `zoom=1` thumbnails are 128px; zoom=0 is the largest Google serves.
        coverUrl: thumbnail
          ? thumbnail
              .replace(/([?&])zoom=\d/, '$1zoom=0')
              .replace(/&edge=curl/, '')
          : null,
        format: isEbook ? ('ebook' as const) : ('print' as const),
        storeUrl:
          isEbook && forSale
            ? `https://play.google.com/store/books/details?id=${encodeURIComponent(id)}`
            : null,
      },
    ];
  });
}

/** Open Library `search.json` response → candidates. */
export function parseOpenLibrarySearch(payload: unknown): BookCandidate[] {
  return rows(record(payload)?.docs).flatMap(doc => {
    const key = text(doc.key);
    const title = text(doc.title);
    if (!key || !title) return [];
    const coverId = typeof doc.cover_i === 'number' ? doc.cover_i : null;
    const year =
      typeof doc.first_publish_year === 'number'
        ? String(doc.first_publish_year)
        : null;
    return [
      {
        source: 'open_library' as const,
        sourceId: key,
        title,
        subtitle: text(doc.subtitle),
        authors: strings(doc.author_name),
        publisher: strings(doc.publisher)[0] ?? null,
        publishedDate: year,
        description: null,
        isbn13s: uniqueIsbn13s(strings(doc.isbn)),
        coverUrl: coverId
          ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg`
          : null,
        format: null,
        storeUrl: null,
      },
    ];
  });
}

/** Apple Books' "Title: Subtitle" track names split like other sources. */
function splitAppleTitle(value: string): {
  title: string;
  subtitle: string | null;
} {
  const index = value.indexOf(': ');
  return index > 0
    ? { title: value.slice(0, index), subtitle: value.slice(index + 2) || null }
    : { title: value, subtitle: null };
}

/** iTunes Search (`media=ebook` or `media=audiobook`) response → candidates. */
export function parseAppleBooksSearch(payload: unknown): BookCandidate[] {
  return rows(record(payload)?.results).flatMap(row => {
    const isAudiobook =
      row.wrapperType === 'audiobook' || row.kind === 'audiobook';
    const isEbook = row.kind === 'ebook';
    if (!isAudiobook && !isEbook) return [];
    const name = text(isAudiobook ? row.collectionName : row.trackName);
    const id = isAudiobook ? row.collectionId : row.trackId;
    const author = text(row.artistName);
    const storeUrl = httpsUrl(
      text(isAudiobook ? row.collectionViewUrl : row.trackViewUrl)
    );
    if (
      !name ||
      !author ||
      (typeof id !== 'number' && typeof id !== 'string')
    ) {
      return [];
    }
    const { title, subtitle } = splitAppleTitle(
      name.replace(/\s*\((?:Unabridged|Abridged)\)\s*$/i, '')
    );
    const artwork = httpsUrl(text(row.artworkUrl100));
    return [
      {
        source: 'apple_books' as const,
        sourceId: String(id),
        title,
        subtitle,
        authors: author.split(/\s*(?:&|,| and )\s*/).filter(Boolean),
        publisher: null,
        publishedDate: text(row.releaseDate)?.slice(0, 10) ?? null,
        description: plainDescription(row.description),
        isbn13s: [],
        coverUrl: artwork ? artwork.replace(/100x100bb/, '1200x1200bb') : null,
        format: isAudiobook ? ('audiobook' as const) : ('ebook' as const),
        storeUrl,
      },
    ];
  });
}

async function readJson(
  url: string,
  signal?: AbortSignal
): Promise<{ ok: true; body: unknown } | { ok: false; status: number }> {
  try {
    const response = await fetch(url, {
      signal: signal
        ? AbortSignal.any([AbortSignal.timeout(TIMEOUT_MS), signal])
        : AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return { ok: false, status: response.status };
    return { ok: true, body: await response.json() };
  } catch {
    return { ok: false, status: 0 };
  }
}

function failure(status: number): BookSourceResult {
  return { ok: false, reason: status === 429 ? 'rate_limited' : 'unavailable' };
}

async function googleBooks({
  author,
  signal,
}: BookSourceQuery): Promise<BookSourceResult> {
  const q = encodeURIComponent(`inauthor:"${author}"`);
  const response = await readJson(
    `https://www.googleapis.com/books/v1/volumes?q=${q}&maxResults=40&printType=books`,
    signal
  );
  return response.ok
    ? { ok: true, candidates: parseGoogleBooksVolumes(response.body) }
    : failure(response.status);
}

const OPEN_LIBRARY_FIELDS =
  'key,title,subtitle,author_name,first_publish_year,publisher,isbn,cover_i';

async function openLibrary({
  author,
  signal,
}: BookSourceQuery): Promise<BookSourceResult> {
  const response = await readJson(
    `https://openlibrary.org/search.json?author=${encodeURIComponent(author)}&limit=40&fields=${OPEN_LIBRARY_FIELDS}`,
    signal
  );
  return response.ok
    ? { ok: true, candidates: parseOpenLibrarySearch(response.body) }
    : failure(response.status);
}

async function appleBooks({
  author,
  signal,
}: BookSourceQuery): Promise<BookSourceResult> {
  const term = encodeURIComponent(author);
  const [ebooks, audiobooks] = await Promise.all([
    readJson(
      `https://itunes.apple.com/search?term=${term}&media=ebook&entity=ebook&attribute=authorTerm&limit=50&country=us`,
      signal
    ),
    readJson(
      `https://itunes.apple.com/search?term=${term}&media=audiobook&entity=audiobook&attribute=authorTerm&limit=50&country=us`,
      signal
    ),
  ]);
  if (!ebooks.ok && !audiobooks.ok) return failure(ebooks.status);
  return {
    ok: true,
    candidates: [
      ...(ebooks.ok ? parseAppleBooksSearch(ebooks.body) : []),
      ...(audiobooks.ok ? parseAppleBooksSearch(audiobooks.body) : []),
    ],
  };
}

export function createDefaultBookSources(): BookSources {
  return { googleBooks, openLibrary, appleBooks };
}
