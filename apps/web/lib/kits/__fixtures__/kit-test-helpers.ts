import { loadCastingBoard } from '../seed';
import { buildShotSpec, type ShotSpecInput } from '../shot-spec';
import type { KitElementDraft } from '../versioning';
import { EVAL_KIT } from './ref-picker-evals';

export const AT = new Date('2026-12-02T10:00:00.000Z');

export const draft = (
  overrides: Partial<KitElementDraft> = {}
): KitElementDraft => ({
  id: 'outfit:denim',
  type: 'outfit',
  canonicalRefs: [
    { url: 'https://refs.jov.ie/denim/front.png', view: 'front' },
  ],
  spec: 'raw denim jacket',
  tags: ['style'],
  provenance: { source: 'generated', originAssetId: 'asset_1' },
  ...overrides,
});

export const board = () => structuredClone(loadCastingBoard());

export const baseSpec = (overrides: Partial<ShotSpecInput['parts']> = {}) =>
  buildShotSpec({
    kitId: EVAL_KIT.id,
    parts: {
      character: { kind: 'elements', elementIds: ['model:C02'] },
      wardrobe: { kind: 'elements', elementIds: ['outfit:cropped-leather'] },
      environment: { kind: 'elements', elementIds: ['location:live-room'] },
      props: { kind: 'none' },
      activity: { kind: 'ask' },
      lighting: { kind: 'elements', elementIds: ['style:neon-key'] },
      ...overrides,
    },
    ask: { activity: 'singing', copy: 'Out now' },
  });
