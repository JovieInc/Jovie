import type { KitPreCheckCode } from '../checks';
import type { ImageModelId } from '../ref-picker';
import type { Kit, KitElement } from '../schema';
import { seedModelElements } from '../seed';
import type { ShotSpecInput } from '../shot-spec';
import { createElement, createKit, lockElement } from '../versioning';

const LOCKED_AT = new Date('2026-12-01T00:00:00.000Z');
const REF_HOST = 'https://refs.jov.ie/kits/eval';

function locked(
  id: string,
  type: KitElement['type'],
  views: readonly string[],
  spec: string,
  tags: KitElement['tags'] = []
): KitElement {
  return lockElement(
    createElement({
      id,
      type,
      canonicalRefs: views.map(view => ({
        url: `${REF_HOST}/${id.replace(':', '-')}/${view}.png`,
        view,
      })),
      spec,
      tags,
      provenance: { source: 'imported', originAssetId: `eval/${id}` },
    }),
    LOCKED_AT
  );
}

export const EVAL_KIT: Kit = createKit({
  id: 'kit:eval-live-room',
  name: 'Eval kit: Bubblegum Factory live room',
  elements: [
    ...seedModelElements().filter(element =>
      ['model:C02', 'model:C03', 'model:C04', 'model:C05'].includes(element.id)
    ),
    locked(
      'outfit:cropped-leather',
      'outfit',
      ['front', 'back'],
      'cropped black leather jacket, white tee'
    ),
    locked(
      'location:live-room',
      'location',
      ['wide', 'detail'],
      'Bubblegum Factory live room, pink acoustic foam'
    ),
    locked('prop:ribbon-mic', 'prop', ['hero'], 'vintage ribbon microphone'),
    locked(
      'brand:jovie-mark',
      'brand',
      ['mark'],
      'Jovie wordmark, small, bottom right'
    ),
    locked(
      'style:neon-key',
      'style',
      ['reference'],
      'magenta neon key light from left'
    ),
    locked('retouch:clean-skin', 'retouch', ['reference'], 'light, true skin'),
    locked(
      'prop:cigarette',
      'prop',
      ['hero'],
      'lit cigarette, never in frame',
      ['avoid']
    ),
  ],
});

const ref = (id: string, view: string) =>
  `${REF_HOST}/${id.replace(':', '-')}/${view}.png`;
const identity = (modelId: string, view: string) =>
  `virtual-model://${modelId}/${view}`;

export interface RefPickerEvalCase {
  readonly name: string;
  readonly modelId: ImageModelId;
  readonly spec: ShotSpecInput;
  readonly expectedRefs: readonly string[];
  readonly expectedFindings: readonly KitPreCheckCode[];
}

const none = { kind: 'none' } as const;
const els = (...elementIds: string[]) =>
  ({ kind: 'elements', elementIds }) as const;

export const REF_PICKER_EVAL_CASES: readonly RefPickerEvalCase[] = [
  {
    name: 'solo artist in the live room fills FLUX.2 identity-first',
    modelId: 'flux-2',
    spec: {
      kitId: EVAL_KIT.id,
      parts: {
        character: els('model:C02'),
        wardrobe: els('outfit:cropped-leather'),
        environment: els('location:live-room'),
        props: none,
        activity: { kind: 'ask' },
        lighting: els('style:neon-key'),
      },
      ask: { activity: 'tracking vocals at the mic' },
    },
    expectedRefs: [
      identity('C02', 'portrait'),
      identity('C02', 'three-quarter'),
      ref('outfit:cropped-leather', 'front'),
      ref('location:live-room', 'wide'),
      ref('style:neon-key', 'reference'),
      identity('C02', 'profile'),
      identity('C02', 'full-body-front'),
      ref('outfit:cropped-leather', 'back'),
    ],
    expectedFindings: [],
  },
  {
    name: 'duo on Nano Banana gives each character a portrait first',
    modelId: 'nano-banana-2.1',
    spec: {
      kitId: EVAL_KIT.id,
      parts: {
        character: els('model:C02', 'model:C03'),
        wardrobe: els('outfit:cropped-leather'),
        environment: els('location:live-room'),
        props: none,
        activity: none,
        lighting: none,
      },
      ask: {},
    },
    expectedRefs: [
      identity('C02', 'portrait'),
      identity('C03', 'portrait'),
      identity('C02', 'three-quarter'),
      identity('C03', 'three-quarter'),
      ref('outfit:cropped-leather', 'front'),
      ref('location:live-room', 'wide'),
      identity('C02', 'profile'),
      identity('C02', 'full-body-front'),
    ],
    expectedFindings: [],
  },
  {
    name: 'product shot without a character on GPT Image',
    modelId: 'gpt-image',
    spec: {
      kitId: EVAL_KIT.id,
      parts: {
        character: none,
        wardrobe: none,
        environment: els('location:live-room'),
        props: els('prop:ribbon-mic', 'brand:jovie-mark'),
        activity: none,
        lighting: els('style:neon-key', 'retouch:clean-skin'),
      },
      ask: { copy: 'Release day.' },
    },
    expectedRefs: [
      ref('location:live-room', 'wide'),
      ref('prop:ribbon-mic', 'hero'),
      ref('brand:jovie-mark', 'mark'),
      ref('style:neon-key', 'reference'),
      ref('retouch:clean-skin', 'reference'),
      ref('location:live-room', 'detail'),
    ],
    expectedFindings: [],
  },
  {
    name: 'four-character group spends the whole budget on identity',
    modelId: 'nano-banana-2.1',
    spec: {
      kitId: EVAL_KIT.id,
      parts: {
        character: els('model:C02', 'model:C03', 'model:C04', 'model:C05'),
        wardrobe: none,
        environment: els('location:live-room'),
        props: none,
        activity: none,
        lighting: none,
      },
      ask: {},
    },
    expectedRefs: [
      identity('C02', 'portrait'),
      identity('C03', 'portrait'),
      identity('C04', 'portrait'),
      identity('C05', 'portrait'),
      identity('C02', 'three-quarter'),
      identity('C03', 'three-quarter'),
      identity('C04', 'three-quarter'),
      identity('C05', 'three-quarter'),
    ],
    expectedFindings: [],
  },
  {
    name: 'empty-room plate is too sparse to generate',
    modelId: 'flux-2',
    spec: {
      kitId: EVAL_KIT.id,
      parts: {
        character: none,
        wardrobe: none,
        environment: els('location:live-room'),
        props: none,
        activity: { kind: 'ask' },
        lighting: none,
      },
      ask: { activity: 'room at rest after the session' },
    },
    expectedRefs: [
      ref('location:live-room', 'wide'),
      ref('location:live-room', 'detail'),
    ],
    expectedFindings: ['ref-count-below-minimum'],
  },
];
