// Shared frame rules for the ship-time editorial report. The caller supplies
// rendered viewport coordinates and source labels, plus hues from the colour lint.
export const FRAME_WIDTHS = Object.freeze([375, 768, 1024, 1440, 1920]);

/** @param {number} documentHeight @param {number} viewportHeight */
export function frameOffsets(documentHeight, viewportHeight) {
  const bottom = Math.max(0, documentHeight - viewportHeight);
  const step = Math.max(1, Math.floor(viewportHeight / 2));
  const offsets = [];
  for (let top = 0; top < bottom; top += step) offsets.push(top);
  offsets.push(bottom);
  return offsets;
}

/** @typedef {{ source: string, left: number, right: number, top: number, bottom: number }} FrameElement */

/**
 * @param {{
 *   width: number,
 *   height: number,
 *   accents?: { hue: string, source: string }[],
 *   headings?: FrameElement[],
 *   primaryActions?: FrameElement[],
 *   images?: FrameElement[],
 *   clippedText?: string[],
 * }} frame
 */
export function evaluateViewportFrame({
  width,
  height,
  accents = [],
  headings = [],
  primaryActions = [],
  images = [],
  clippedText = [],
}) {
  const findings = [];
  /** @param {string} rule @param {string[]} sources */
  const add = (rule, sources) =>
    findings.push({ rule, sources: [...new Set(sources)] });

  if (new Set(accents.map(accent => accent.hue)).size > 1)
    add(
      'multiple-accent-hues',
      accents.map(accent => accent.source)
    );

  /** @param {FrameElement} element */
  const centered = ({ top, right, bottom, left }) =>
    top >= height * 0.2 &&
    bottom <= height * 0.8 &&
    right > left &&
    bottom > top &&
    left >= 0 &&
    right <= width;
  const centeredHeadings = headings.filter(centered);
  const centeredActions = primaryActions.filter(centered);
  if (centeredHeadings.length > 1)
    add(
      'multiple-headings',
      centeredHeadings.map(heading => heading.source)
    );
  if (centeredActions.length > 1)
    add(
      'multiple-primary-actions',
      centeredActions.map(action => action.source)
    );
  if (clippedText.length) add('clipped-text', clippedText);

  const visible = images.flatMap(image => {
    const imageWidth = image.right - image.left;
    const imageHeight = image.bottom - image.top;
    const visibleWidth = Math.min(image.right, width) - Math.max(image.left, 0);
    const visibleHeight =
      Math.min(image.bottom, height) - Math.max(image.top, 0);
    if (visibleWidth <= 0 || visibleHeight <= 0) return [];
    return [
      {
        ...image,
        share: (visibleWidth * visibleHeight) / (imageWidth * imageHeight),
        // Use viewport-relative size so the same rule applies on mobile and desktop.
        heroSized: imageWidth >= width * 0.3 && imageHeight >= height * 0.3,
      },
    ];
  });

  const focal = visible.filter(image => image.heroSized && image.share >= 0.5);
  const slivers = visible.filter(image => image.share < 0.15);
  if (focal.length && slivers.length)
    add(
      'image-sliver',
      [...focal, ...slivers].map(image => image.source)
    );

  for (const [index, first] of focal.entries()) {
    for (const second of focal.slice(index + 1)) {
      const sideBySide =
        first.right <= second.left || second.right <= first.left;
      const verticalOverlap =
        Math.min(first.bottom, second.bottom, height) -
        Math.max(first.top, second.top, 0);
      if (sideBySide && verticalOverlap > 0)
        add('competing-images', [first.source, second.source]);
    }
  }

  return findings;
}
