import { describe, expect, it } from 'vitest';
import {
  elementTypeForPurpose,
  isKitImportPurpose,
  purposeForElementType,
  suggestKitImportPurpose,
} from './import-purpose';

describe('kit import purpose', () => {
  it.each([
    [{ fileName: 'C03-headshot-front.jpg' }, 'model', 'file-name'],
    [{ fileName: 'denim_jacket_v2.png' }, 'outfit', 'file-name'],
    [{ fileName: 'vintage-guitar.webp' }, 'prop', 'file-name'],
    [{ fileName: 'rooftop-set-dusk.jpg' }, 'location', 'file-name'],
    [{ fileName: 'moodboard_lighting.jpg' }, 'style', 'file-name'],
    [
      { fileName: 'model.jpg', caption: "Don't light it like this" },
      'avoid',
      'caption',
    ],
    [{ fileName: 'avoid-plastic-skin.jpg' }, 'avoid', 'file-name'],
    [{ fileName: 'IMG_2041.HEIC' }, 'style', 'fallback'],
    [
      { fileName: 'IMG_2041.HEIC', generationRole: 'outfit' as const },
      'outfit',
      'generation-role',
    ],
  ])('tags %o as %s', (input, purpose, source) => {
    const suggestion = suggestKitImportPurpose(input);
    expect(suggestion.purpose).toBe(purpose);
    expect(suggestion.source).toBe(source);
  });

  it('marks file-name and fallback tags as low confidence', () => {
    expect(suggestKitImportPurpose({ fileName: 'bag.png' }).confidence).toBe(
      'low'
    );
    expect(suggestKitImportPurpose({ caption: 'the bag' }).confidence).toBe(
      'high'
    );
  });

  it('keeps the element type when retagged to avoid', () => {
    expect(elementTypeForPurpose('avoid', 'outfit')).toBe('outfit');
    expect(elementTypeForPurpose('avoid')).toBe('style');
    expect(elementTypeForPurpose('prop', 'outfit')).toBe('prop');
  });

  it('maps element types to purposes and guards unknown values', () => {
    expect(purposeForElementType('outfit')).toBe('outfit');
    expect(purposeForElementType('brand')).toBeNull();
    expect(isKitImportPurpose('avoid')).toBe(true);
    expect(isKitImportPurpose('layout')).toBe(false);
    expect(isKitImportPurpose(3)).toBe(false);
  });
});
