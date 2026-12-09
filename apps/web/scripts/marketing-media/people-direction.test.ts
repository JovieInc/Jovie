// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { JOVIE_MARKETING_CHARACTER_SYSTEM } from '@/data/marketing/characterSystem';
import {
  type ImageGenerationRequest,
  marketingImagePrompt,
} from './image-adapter';

const eligible = String(
  JOVIE_MARKETING_CHARACTER_SYSTEM.boardDecisions.find(
    decision => decision.campaignEligibility === 'eligible'
  )?.id
);

const request: ImageGenerationRequest = {
  prompt: 'soft off-center light well over dark negative space',
  recipeId: 'soft-editorial-background',
  characterId: null,
  width: 1600,
  height: 900,
  brief: 'editorial background behind a headline',
  quietZone: { position: 'left third', size: '42% of the frame width' },
};

describe('marketing people direction', () => {
  it('sets wardrobe, casting and pose direction for every provider prompt', () => {
    const prompt = marketingImagePrompt(request);
    expect(prompt).toContain('freshly steamed');
    expect(prompt).toContain('natural drape');
    expect(prompt).toContain('standout feature');
    expect(prompt).toContain('clearly nearer the camera than the head');
    expect(prompt).not.toContain('Existing character set:');
  });

  it('identifies the subject and provides other existing cast members for comparison', () => {
    const prompt = marketingImagePrompt({ ...request, characterId: eligible });
    expect(prompt).toContain(`${eligible} (in this shot):`);
    for (const model of JOVIE_MARKETING_CHARACTER_SYSTEM.models) {
      expect(prompt).toContain(model.build);
      expect(prompt).toContain(model.face);
    }
  });
});
