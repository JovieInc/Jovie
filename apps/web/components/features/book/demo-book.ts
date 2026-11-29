import type { BookLandingData } from '@/lib/book-discovery/landing';

/**
 * Fictional book for stories and the render fixture. Store URLs are
 * search routes so no real product is implied.
 */
export const DEMO_BOOK_LANDING: BookLandingData = {
  book: {
    title: 'Signal Over Noise',
    subtitle: 'A Field Guide to Doing Fewer Things Better',
    coverUrl: '/images/demo/book-cover-1.png',
    publisher: 'Northlight',
    publishedYear: '2025',
    formats: ['print', 'ebook', 'audiobook'],
  },
  author: { name: 'Mara Ellison', handle: null },
  stores: [
    {
      key: 'amazon',
      url: 'https://www.amazon.com/s?k=Signal+Over+Noise&i=stripbooks',
    },
    {
      key: 'kindle',
      url: 'https://www.amazon.com/s?k=Signal+Over+Noise&i=digital-text',
    },
    {
      key: 'audible',
      url: 'https://www.audible.com/search?keywords=Signal+Over+Noise',
    },
    {
      key: 'apple_books',
      url: 'https://books.apple.com/us/search?term=Signal+Over+Noise',
    },
    {
      key: 'bookshop',
      url: 'https://bookshop.org/search?keywords=Signal+Over+Noise',
    },
    {
      key: 'barnes_noble',
      url: 'https://www.barnesandnoble.com/s/Signal+Over+Noise',
    },
    {
      key: 'goodreads',
      url: 'https://www.goodreads.com/search?q=Signal+Over+Noise',
    },
  ],
};
