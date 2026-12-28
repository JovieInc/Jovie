import type { AlbumArtStyleId, AlbumArtStylePreset } from './types';

export const ALBUM_ART_STYLES: Record<AlbumArtStyleId, AlbumArtStylePreset> = {
  neo_pop_collage: {
    id: 'neo_pop_collage',
    label: 'Neo Pop',
    description: 'Surreal digital collage with saturated pop color.',
    backgroundPrompt:
      'A surreal glossy digital collage for contemporary music artwork, saturated pop pinks, cyan and yellow accents, hyper-detailed 3D objects, cinematic depth, premium editorial composition, high contrast.',
    overlayTheme: {
      layout: 'bottom_left',
      titleMinSize: 200,
      titleMaxSize: 440,
      artistSize: 104,
      textColor: '#ffffff',
      scrim: 0.72,
    },
  },
  chrome_noir: {
    id: 'chrome_noir',
    label: 'Chrome Noir',
    description: 'Silver, smoke, and hard light.',
    backgroundPrompt:
      'A cinematic album cover background with black and polished chrome surfaces, silver reflections, smoke, hard rim light, dramatic object composition, clean negative space, high-end music campaign aesthetic.',
    overlayTheme: {
      layout: 'center',
      titleMinSize: 180,
      titleMaxSize: 380,
      artistSize: 96,
      textColor: '#f7f7f2',
      scrim: 0.5,
    },
  },
  analog_dream: {
    id: 'analog_dream',
    label: 'Analog Dream',
    description: '35mm grain, bloom, and tactile texture.',
    backgroundPrompt:
      'A tactile photographed album cover background with 35mm film grain, soft bloom, worn paper texture, muted red blue and green tones, real objects arranged like an art-directed still life, nostalgic but modern.',
    overlayTheme: {
      layout: 'bottom_left',
      titleMinSize: 180,
      titleMaxSize: 360,
      artistSize: 96,
      textColor: '#fff8ea',
      scrim: 0.66,
    },
  },
  minimal_icon: {
    id: 'minimal_icon',
    label: 'Icon',
    description: 'One strong symbol with clean space.',
    backgroundPrompt:
      'A minimal premium album cover background with one strong central abstract symbol, restrained color palette, clean negative space, editorial design, subtle texture, iconic and memorable.',
    overlayTheme: {
      layout: 'quiet_corner',
      titleMinSize: 110,
      titleMaxSize: 150,
      artistSize: 84,
      textColor: '#f5f1e8',
      scrim: 0.55,
    },
  },
};

export function getAlbumArtStyle(
  styleId: AlbumArtStyleId | undefined
): AlbumArtStylePreset {
  return styleId ? ALBUM_ART_STYLES[styleId] : ALBUM_ART_STYLES.neo_pop_collage;
}

export function isAlbumArtStyleId(value: string): value is AlbumArtStyleId {
  return value in ALBUM_ART_STYLES;
}
