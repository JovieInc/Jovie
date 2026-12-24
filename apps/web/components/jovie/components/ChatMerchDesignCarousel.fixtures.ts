import type { MerchDesignCarouselResult } from '@/lib/merch/types';

/** Three ready concepts, shared by the merch carousel tests. */
export const result: MerchDesignCarouselResult = {
  success: true,
  generationId: '00000000-0000-4000-8000-000000000010',
  designs: [
    {
      id: '00000000-0000-4000-8000-000000000011',
      option_number: 1,
      design_name: 'Signal Vintage',
      concept: 'Distressed type and a one-color emblem.',
      status: 'ready',
      preview_url: 'https://blob.example.com/one.png',
      slots: { artist_name: 'Signal' },
    },
    {
      id: '00000000-0000-4000-8000-000000000012',
      option_number: 2,
      design_name: 'Signal Mono',
      concept: 'Editorial type with open space.',
      status: 'ready',
      preview_url: 'https://blob.example.com/two.png',
      slots: { artist_name: 'Signal' },
    },
    {
      id: '00000000-0000-4000-8000-000000000013',
      option_number: 3,
      design_name: 'Signal Bold',
      concept: 'Large type with a compact emblem.',
      status: 'ready',
      preview_url: 'https://blob.example.com/three.png',
      slots: { artist_name: 'Signal' },
    },
  ],
};
