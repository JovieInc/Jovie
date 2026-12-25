import { z } from 'zod';
import {
  getRetouchStyleVersion,
  WHITE_SPACE_STYLE_ID,
} from '@/lib/services/retouching/style';
import type { KitElementInput, KitInput } from './schema';

export const VIRTUAL_MODELS_CANON_PATH = 'canon/virtual-models.json';

const canonSchema = z.object({
  schema: z.literal('jovie-marketing-character-system/v2'),
  removed: z.array(z.string()),
  boardDecisions: z.array(
    z.object({ id: z.string(), campaignEligibility: z.string() })
  ),
  models: z.array(
    z.object({
      id: z.string().regex(/^C\d{2}$/),
      status: z.string(),
      sex: z.string(),
      age: z.number(),
      heightCm: z.number(),
      build: z.string(),
      hair: z.string(),
      eyes: z.string(),
      face: z.string(),
      traits: z.array(z.string()),
      stylingConstraints: z.array(z.string()),
    })
  ),
});

type CanonModel = z.infer<typeof canonSchema>['models'][number];

function modelSpec(model: CanonModel): string {
  return [
    `${model.sex}, ${model.age}, ${model.heightCm} cm, ${model.build}`,
    `hair: ${model.hair}`,
    `eyes: ${model.eyes}`,
    `face: ${model.face}`,
    `traits: ${model.traits.join('; ')}`,
    `constraints: ${model.stylingConstraints.join('; ')}`,
  ].join('\n');
}

/**
 * Drafts the Jovie house kit from canon: one `model` element per casting-board
 * passport and the White Space `retouch` rules. Canon holds no reference
 * images yet, so model elements stay unlockable until refs are attached;
 * only board decisions marked `eligible` are cleared for campaigns.
 */
export function draftHouseKit(canon: unknown, ownerId: string): KitInput {
  const parsed = canonSchema.parse(canon);
  const eligible = new Set(
    parsed.boardDecisions
      .filter(decision => decision.campaignEligibility === 'eligible')
      .map(decision => decision.id)
  );
  const removed = new Set(parsed.removed);

  const models: KitElementInput[] = parsed.models
    .filter(model => !removed.has(model.id))
    .map(model => ({
      id: `model-${model.id.toLowerCase()}`,
      kind: 'model',
      version: 1,
      name: model.id,
      spec: modelSpec(model),
      refs: [],
      campaignEligible: model.status === 'active' && eligible.has(model.id),
      source: { canon: VIRTUAL_MODELS_CANON_PATH, key: model.id },
    }));

  const retouch: KitElementInput = {
    id: `retouch-${WHITE_SPACE_STYLE_ID}`,
    kind: 'retouch',
    version: 1,
    name: 'White Space',
    spec: `White Space retouch style, prompt sha256 ${getRetouchStyleVersion()}`,
    refs: [],
    campaignEligible: true,
    source: {
      canon: 'apps/web/lib/services/retouching/styles/white-space.md',
      key: WHITE_SPACE_STYLE_ID,
    },
  };

  return {
    id: 'jovie-house',
    ownerId,
    version: 1,
    name: 'Jovie house kit',
    elements: [...models, retouch],
  };
}
