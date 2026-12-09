import type { MetadataRoute } from 'next';

export default function manifest() {
  return {
    id: '/app/ov',
    name: 'Ovie',
    short_name: 'Ovie',
    start_url: '/app/ov',
    scope: '/',
    display: 'standalone',
    icons: [
      {
        src: '/web-app-manifest-192x192.png',
        sizes: '192x192',
        type: 'image/png',
      },
      {
        src: '/web-app-manifest-512x512.png',
        sizes: '512x512',
        type: 'image/png',
      },
    ],
  } satisfies MetadataRoute.Manifest;
}
