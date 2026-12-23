/**
 * Import purpose for kit references (JOV-17677).
 *
 * Every reference dragged into a kit or produced by a generation is tagged
 * with what it is for in a shot. Tagging is deterministic (no model calls):
 * an explicit generation role wins, then caption words, then file name words.
 * The person changes the tag with one tap; that choice is final and is never
 * re-derived.
 */

export const KIT_IMPORT_PURPOSES = [
  'model',
  'outfit',
  'prop',
  'location',
  'style',
  'avoid',
] as const;

export type KitImportPurpose = (typeof KIT_IMPORT_PURPOSES)[number];

export const KIT_ELEMENT_TYPES = [
  'model',
  'outfit',
  'prop',
  'location',
  'style',
  'retouch',
  'brand',
] as const;

export type KitElementType = (typeof KIT_ELEMENT_TYPES)[number];

export const KIT_IMPORT_PURPOSE_LABELS: Record<KitImportPurpose, string> = {
  model: 'Model',
  outfit: 'Outfit',
  prop: 'Prop',
  location: 'Location',
  style: 'Style',
  avoid: 'Avoid',
};

const WORDS: Record<KitImportPurpose, readonly string[]> = {
  avoid: [
    'avoid',
    'dont',
    'donot',
    'never',
    'negative',
    'reject',
    'banned',
    'wrong',
    'nope',
  ],
  model: [
    'model',
    'face',
    'headshot',
    'portrait',
    'talent',
    'casting',
    'passport',
    'identity',
    'person',
  ],
  outfit: [
    'outfit',
    'wardrobe',
    'look',
    'dress',
    'jacket',
    'shirt',
    'tee',
    'hoodie',
    'shoes',
    'sneakers',
    'jeans',
    'fit',
    'garment',
    'merch',
  ],
  prop: [
    'prop',
    'object',
    'product',
    'bag',
    'guitar',
    'mic',
    'microphone',
    'vinyl',
    'record',
    'bottle',
    'phone',
    'headphones',
  ],
  location: [
    'location',
    'set',
    'scene',
    'room',
    'studio',
    'street',
    'background',
    'backdrop',
    'interior',
    'exterior',
    'beach',
    'rooftop',
  ],
  style: [
    'style',
    'mood',
    'moodboard',
    'lighting',
    'light',
    'grade',
    'palette',
    'camera',
    'lens',
    'film',
    'editorial',
    'reference',
    'ref',
  ],
};

const ORDER: readonly KitImportPurpose[] = [
  'avoid',
  'model',
  'outfit',
  'prop',
  'location',
  'style',
];

export type KitPurposeSuggestion = Readonly<{
  purpose: KitImportPurpose;
  confidence: 'high' | 'low';
  /** Which signal decided it: role, caption, file name, or the fallback. */
  source: 'generation-role' | 'caption' | 'file-name' | 'fallback';
}>;

function tokens(text: string): Set<string> {
  return new Set(
    text
      .normalize('NFKD')
      .toLowerCase()
      .replace(/\.[a-z0-9]{2,5}$/, '')
      .replace(/['’]/g, '')
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
  );
}

function match(text: string | null | undefined): KitImportPurpose | null {
  if (!text) return null;
  const found = tokens(text);
  return (
    ORDER.find(purpose => WORDS[purpose].some(word => found.has(word))) ?? null
  );
}

export function suggestKitImportPurpose(input: {
  readonly fileName?: string | null;
  readonly caption?: string | null;
  /** The element type a generation was asked to produce, when known. */
  readonly generationRole?: KitElementType | null;
}): KitPurposeSuggestion {
  const role = input.generationRole
    ? purposeForElementType(input.generationRole)
    : null;
  if (role)
    return { purpose: role, confidence: 'high', source: 'generation-role' };
  const caption = match(input.caption);
  if (caption)
    return { purpose: caption, confidence: 'high', source: 'caption' };
  const file = match(input.fileName);
  if (file) return { purpose: file, confidence: 'low', source: 'file-name' };
  return { purpose: 'style', confidence: 'low', source: 'fallback' };
}

export function purposeForElementType(
  type: KitElementType
): KitImportPurpose | null {
  return (KIT_IMPORT_PURPOSES as readonly string[]).includes(type)
    ? (type as KitImportPurpose)
    : null;
}

/**
 * Element type that a purpose implies. `avoid` is a negative reference and
 * keeps whatever type the element already had (style for a new one).
 */
export function elementTypeForPurpose(
  purpose: KitImportPurpose,
  current: KitElementType | null = null
): KitElementType {
  if (purpose === 'avoid') return current ?? 'style';
  return purpose;
}

export function isKitImportPurpose(value: unknown): value is KitImportPurpose {
  return (
    typeof value === 'string' &&
    (KIT_IMPORT_PURPOSES as readonly string[]).includes(value)
  );
}
