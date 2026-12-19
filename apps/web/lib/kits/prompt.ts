import type { Kit } from './schema';
import {
  resolveShotElements,
  SHOT_SPEC_PARTS,
  type ShotSpec,
  type ShotSpecPartName,
} from './shot-spec';

const PART_LABELS: Readonly<Record<ShotSpecPartName, string>> = {
  character: 'Character',
  wardrobe: 'Wardrobe',
  environment: 'Environment',
  props: 'Props',
  activity: 'Activity',
  lighting: 'Lighting',
};

function oneLine(text: string): string {
  return text.replaceAll(/\s+/gu, ' ').trim();
}

/**
 * Builds the generation prompt from kit element specs only. The ask's free
 * text can fill the activity (when the spec says so) and the copy line; it
 * never reaches character, wardrobe or any other identity-bearing part.
 */
export function assembleShotPrompt(kit: Kit, spec: ShotSpec): string {
  const resolved = new Map(
    resolveShotElements(kit, spec).map(entry => [entry.part, entry.elements])
  );
  const lines = SHOT_SPEC_PARTS.map(part => {
    const value =
      part === 'activity' && spec.parts.activity.kind === 'ask'
        ? (spec.ask.activity ?? '')
        : (resolved.get(part) ?? [])
            .map(element => oneLine(element.spec))
            .join(' | ');
    return `${PART_LABELS[part]}: ${value || 'none'}`;
  });
  if (spec.ask.copy) lines.push(`Copy: ${oneLine(spec.ask.copy)}`);
  return lines.join('\n');
}
