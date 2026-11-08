/**
 * Provider-shaped payloads for "Daniel Kang". The book's metadata (title,
 * subtitle, Wiley, 2025, ISBN-13s 9781394254910 print / 9781394254927
 * ebook) matches the publisher and library listings checked on 2026-11-08.
 * They are written to each provider's documented response shape, not
 * recorded, and include namesakes the discovery must drop or rank lower.
 */

export const GOOGLE_BOOKS_DANIEL_KANG = {
  kind: 'books#volumes',
  totalItems: 3,
  items: [
    {
      id: 'gb-super-upside-print',
      volumeInfo: {
        title: 'The Super Upside Factor',
        subtitle: 'Asymmetric Principles that Will 10X Your Life',
        authors: ['Daniel S. Kang'],
        publisher: 'John Wiley & Sons',
        publishedDate: '2025-03-25',
        description:
          '<p>A practical playbook from a former venture capitalist to maximize luck in life and career.</p>',
        industryIdentifiers: [
          { type: 'ISBN_13', identifier: '9781394254910' },
          { type: 'ISBN_10', identifier: '1394254911' },
        ],
        imageLinks: {
          thumbnail:
            'http://books.google.com/books/content?id=gb-super-upside-print&printsec=frontcover&img=1&zoom=1&edge=curl&source=gbs_api',
        },
      },
      saleInfo: { saleability: 'NOT_FOR_SALE', isEbook: false },
    },
    {
      id: 'gb-super-upside-ebook',
      volumeInfo: {
        title: 'The Super Upside Factor',
        subtitle: 'Asymmetric Principles that Will 10X Your Life',
        authors: ['Daniel S. Kang'],
        publisher: 'John Wiley & Sons',
        publishedDate: '2025-03-19',
        industryIdentifiers: [{ type: 'ISBN_13', identifier: '9781394254927' }],
      },
      saleInfo: { saleability: 'FOR_SALE', isEbook: true },
    },
    {
      id: 'gb-namesake',
      volumeInfo: {
        title: 'Korean Cooking at Home',
        authors: ['David Kang'],
        industryIdentifiers: [{ type: 'ISBN_13', identifier: '9780804429573' }],
      },
      saleInfo: { saleability: 'FOR_SALE', isEbook: false },
    },
  ],
};

export const OPEN_LIBRARY_DANIEL_KANG = {
  numFound: 2,
  docs: [
    {
      key: '/works/OL-super-upside-W',
      title: 'The Super Upside Factor',
      author_name: ['Daniel Kang'],
      first_publish_year: 2025,
      publisher: ['Wiley'],
      isbn: ['9781394254910', '1394254911', '9781394254927'],
      cover_i: 15000001,
    },
    {
      key: '/works/OL-namesake-W',
      title: 'Distributed Systems Notes',
      author_name: ['Daniel Kang-Lee'],
      first_publish_year: 2019,
      isbn: ['9791032305690'],
    },
  ],
};

export const APPLE_EBOOKS_DANIEL_KANG = {
  resultCount: 1,
  results: [
    {
      kind: 'ebook',
      trackId: 6700000001,
      trackName:
        'The Super Upside Factor: Asymmetric Principles that Will 10X Your Life',
      artistName: 'Daniel Kang',
      trackViewUrl:
        'https://books.apple.com/us/book/the-super-upside-factor/id6700000001?uo=4',
      artworkUrl100:
        'https://is1-ssl.mzstatic.com/image/thumb/Publication/super-upside/100x100bb.jpg',
      releaseDate: '2025-03-19T07:00:00Z',
    },
  ],
};

export const APPLE_AUDIOBOOKS_DANIEL_KANG = {
  resultCount: 1,
  results: [
    {
      wrapperType: 'audiobook',
      collectionId: 6700000002,
      collectionName: 'The Super Upside Factor (Unabridged)',
      artistName: 'Daniel Kang',
      collectionViewUrl:
        'https://books.apple.com/us/audiobook/the-super-upside-factor-unabridged/id6700000002?uo=4',
      artworkUrl100:
        'https://is1-ssl.mzstatic.com/image/thumb/Music/super-upside-audio/100x100bb.jpg',
      releaseDate: '2025-03-25T07:00:00Z',
    },
  ],
};
