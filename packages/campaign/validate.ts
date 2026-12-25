import type { BrandPack, CampaignBrief, Slide } from './types';

export type BriefErrorCode =
  | 'brand-mismatch'
  | 'unknown-fact'
  | 'claim-violation'
  | 'headline-too-long'
  | 'message-too-long'
  | 'message-too-large'
  | 'record-too-long'
  | 'end-customised'
  | 'final-message-not-headline'
  | 'photo-missing'
  | 'photo-not-allowed'
  | 'button-not-allowed'
  | 'empty-rotation';

export interface BriefError {
  readonly code: BriefErrorCode;
  readonly path: string;
  readonly message: string;
}

export class InvalidBriefError extends Error {
  readonly errors: readonly BriefError[];
  constructor(briefId: string, errors: readonly BriefError[]) {
    super(
      `Campaign brief "${briefId}" is invalid: ${errors.map(error => `${error.path}: ${error.message}`).join('; ')}`
    );
    this.name = 'InvalidBriefError';
    this.errors = errors;
  }
}

/** Every string the brief renders, with where it renders. */
export function renderedText(
  brief: CampaignBrief
): readonly { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  brief.headline.forEach((text, i) =>
    out.push({ path: `headline[${i}]`, text })
  );
  brief.slides.forEach((slide, i) => {
    const at = `slides[${i}]`;
    if (slide.kind === 'record') {
      if (slide.time) out.push({ path: `${at}.time`, text: slide.time });
      slide.lines.forEach((line, j) => {
        out.push({ path: `${at}.lines[${j}].label`, text: line.label });
        out.push({ path: `${at}.lines[${j}].value`, text: line.value });
      });
    } else if (slide.kind === 'message' && slide.lines) {
      slide.lines.forEach((text, j) =>
        out.push({ path: `${at}.lines[${j}]`, text })
      );
    }
  });
  brief.page.sections.forEach((section, i) => {
    out.push({ path: `page.sections[${i}].heading`, text: section.heading });
    out.push({ path: `page.sections[${i}].body`, text: section.body });
  });
  out.push({ path: 'button.label', text: brief.button.label });
  return out;
}

function validateSlide(
  slide: Slide,
  i: number,
  pack: BrandPack,
  errors: BriefError[],
  brief: CampaignBrief
): void {
  const at = `slides[${i}]`;
  switch (slide.kind) {
    case 'record':
      if (slide.lines.length > pack.maxRecordLines)
        errors.push({
          code: 'record-too-long',
          path: at,
          message: `Record slides take at most ${pack.maxRecordLines} lines.`,
        });
      if (slide.photo !== null)
        brief.rotation.forEach((variant, v) => {
          if (!variant.photos[slide.photo as number])
            errors.push({
              code: 'photo-missing',
              path: `rotation[${v}]`,
              message: `Variant "${variant.id}" has no photo ${slide.photo} for ${at}.`,
            });
        });
      return;
    case 'message': {
      const lines = slide.lines ?? brief.headline;
      if (lines.length > pack.message.maxLines)
        errors.push({
          code: 'message-too-long',
          path: at,
          message: `Message slides take at most ${pack.message.maxLines} lines.`,
        });
      if ((slide.sizePct ?? pack.message.sizePct) > pack.message.maxSizePct)
        errors.push({
          code: 'message-too-large',
          path: at,
          message: `Message type is capped at ${pack.message.maxSizePct * 100}% of slide width.`,
        });
      return;
    }
    case 'end':
      if (Object.keys(slide).some(key => key !== 'kind'))
        errors.push({
          code: 'end-customised',
          path: at,
          message:
            'The end slide belongs to the brand pack; a brief cannot set its content.',
        });
      return;
  }
}

export function validateBrief(
  brief: CampaignBrief,
  pack: BrandPack
): readonly BriefError[] {
  const errors: BriefError[] = [];
  if (brief.brand !== pack.name)
    errors.push({
      code: 'brand-mismatch',
      path: 'brand',
      message: `Brief brand "${brief.brand}" does not match pack "${pack.name}".`,
    });
  brief.facts.forEach((fact, i) => {
    if (!pack.facts.includes(fact))
      errors.push({
        code: 'unknown-fact',
        path: `facts[${i}]`,
        message: `"${fact}" is not a fact ${pack.name} can claim.`,
      });
  });
  if (
    brief.headline.length === 0 ||
    brief.headline.length > pack.message.maxLines
  )
    errors.push({
      code: 'headline-too-long',
      path: 'headline',
      message: `The headline takes 1 to ${pack.message.maxLines} lines.`,
    });
  brief.slides.forEach((slide, i) =>
    validateSlide(slide, i, pack, errors, brief)
  );
  const messages = brief.slides.filter(slide => slide.kind === 'message');
  const finalMessage = messages[messages.length - 1];
  if (finalMessage?.lines)
    errors.push({
      code: 'final-message-not-headline',
      path: 'slides',
      message:
        'The final message slide must read brief.headline so ad and page cannot drift.',
    });
  if (brief.rotation.length === 0)
    errors.push({
      code: 'empty-rotation',
      path: 'rotation',
      message: 'Add at least one rotation variant.',
    });
  brief.rotation.forEach((variant, v) =>
    variant.photos.forEach((photo, p) => {
      if (!pack.photoPool.includes(photo.id))
        errors.push({
          code: 'photo-not-allowed',
          path: `rotation[${v}].photos[${p}]`,
          message: `Photo "${photo.id}" is not in the ${pack.name} photo pool.`,
        });
    })
  );
  if (
    brief.button.label !== pack.button.label ||
    brief.button.hrefKind !== pack.button.hrefKind
  )
    errors.push({
      code: 'button-not-allowed',
      path: 'button',
      message: `Use the pack button "${pack.button.label}" (${pack.button.hrefKind}).`,
    });
  for (const { path, text } of renderedText(brief))
    for (const violation of pack.claimsCheck(text))
      errors.push({
        code: 'claim-violation',
        path,
        message: `${violation.rule}: ${violation.message}`,
      });
  return errors;
}

export function assertValidBrief(brief: CampaignBrief, pack: BrandPack): void {
  const errors = validateBrief(brief, pack);
  if (errors.length > 0) throw new InvalidBriefError(brief.id, errors);
}
