/**
 * Provider-shaped payloads for a fictional author, "Mara Ellison", and a
 * fictional book (ISBN-13s 9781999990015 print / 9781999990022 ebook, valid
 * checksums, not real listings). They are written to each provider's
 * documented response shape, not recorded, and include namesakes the
 * discovery must drop or rank lower.
 */

export const GOOGLE_BOOKS_MARA_ELLISON = {
  kind: 'books#volumes',
  totalItems: 3,
  items: [
    {
      id: 'gb-quiet-advantage-print',
      volumeInfo: {
        title: 'The Quiet Advantage',
        subtitle: 'Small Habits that Compound at Work',
        authors: ['Mara J. Ellison'],
        publisher: 'Northlight Press',
        publishedDate: '2025-03-25',
        description:
          '<p>A practical playbook from a former radio producer to maximize luck in life and career.</p>',
        industryIdentifiers: [
          { type: 'ISBN_13', identifier: '9781999990015' },
          { type: 'ISBN_10', identifier: '1999990013' },
        ],
        imageLinks: {
          thumbnail:
            'http://books.google.com/books/content?id=gb-quiet-advantage-print&printsec=frontcover&img=1&zoom=1&edge=curl&source=gbs_api',
        },
      },
      saleInfo: { saleability: 'NOT_FOR_SALE', isEbook: false },
    },
    {
      id: 'gb-quiet-advantage-ebook',
      volumeInfo: {
        title: 'The Quiet Advantage',
        subtitle: 'Small Habits that Compound at Work',
        authors: ['Mara J. Ellison'],
        publisher: 'Northlight Press',
        publishedDate: '2025-03-19',
        industryIdentifiers: [{ type: 'ISBN_13', identifier: '9781999990022' }],
      },
      saleInfo: { saleability: 'FOR_SALE', isEbook: true },
    },
    {
      id: 'gb-namesake',
      volumeInfo: {
        title: 'Weeknight Gardening',
        authors: ['Maria Ellison'],
        industryIdentifiers: [{ type: 'ISBN_13', identifier: '9780804429573' }],
      },
      saleInfo: { saleability: 'FOR_SALE', isEbook: false },
    },
  ],
};

export const OPEN_LIBRARY_MARA_ELLISON = {
  numFound: 2,
  docs: [
    {
      key: '/works/OL-quiet-advantage-W',
      title: 'The Quiet Advantage',
      author_name: ['Mara Ellison'],
      first_publish_year: 2025,
      publisher: ['Northlight'],
      isbn: ['9781999990015', '1999990013', '9781999990022'],
      cover_i: 15000001,
    },
    {
      key: '/works/OL-namesake-W',
      title: 'Distributed Systems Notes',
      author_name: ['Mara Ellison-Price'],
      first_publish_year: 2019,
      isbn: ['9791032305690'],
    },
  ],
};

export const APPLE_EBOOKS_MARA_ELLISON = {
  resultCount: 1,
  results: [
    {
      kind: 'ebook',
      trackId: 6700000001,
      trackName: 'The Quiet Advantage: Small Habits that Compound at Work',
      artistName: 'Mara Ellison',
      trackViewUrl:
        'https://books.apple.com/us/book/the-quiet-advantage/id6700000001?uo=4',
      artworkUrl100:
        'https://is1-ssl.mzstatic.com/image/thumb/Publication/quiet-advantage/100x100bb.jpg',
      releaseDate: '2025-03-19T07:00:00Z',
    },
  ],
};

export const APPLE_AUDIOBOOKS_MARA_ELLISON = {
  resultCount: 1,
  results: [
    {
      wrapperType: 'audiobook',
      collectionId: 6700000002,
      collectionName: 'The Quiet Advantage (Unabridged)',
      artistName: 'Mara Ellison',
      collectionViewUrl:
        'https://books.apple.com/us/audiobook/the-quiet-advantage-unabridged/id6700000002?uo=4',
      artworkUrl100:
        'https://is1-ssl.mzstatic.com/image/thumb/Music/quiet-advantage-audio/100x100bb.jpg',
      releaseDate: '2025-03-25T07:00:00Z',
    },
  ],
};
