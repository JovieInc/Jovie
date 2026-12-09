import type { Node } from '@tiptap/pm/model';
import type { StepMap, Transform } from '@tiptap/pm/transform';

type CommentRange = Readonly<{ from: number; to: number }>;

export type DocumentCommentAnchor = Readonly<{
  quote: string;
  range: CommentRange | null;
}>;

export function createDocumentCommentAnchor(
  doc: Node,
  from: number,
  to: number
): DocumentCommentAnchor | null {
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 0 ||
    to > doc.content.size ||
    from >= to
  ) {
    return null;
  }

  const quote = doc.textBetween(from, to, '\n');
  return quote.trim() ? { quote, range: { from, to } } : null;
}

function mapRange(range: CommentRange, step: StepMap): CommentRange | null {
  // Replacement text has no claim to an anchor if the step removed the
  // entire selection, even when the replacement has the same length.
  let coveredThrough = range.from;
  step.forEach((oldStart, oldEnd) => {
    if (oldStart <= coveredThrough) {
      coveredThrough = Math.max(coveredThrough, oldEnd);
    }
  });
  if (coveredThrough >= range.to) return null;

  // Insertions at the edges are outside the comment. Insertions inside
  // the selection move its end along with the original text.
  const from = step.map(range.from, 1);
  const to = step.map(range.to, -1);
  if (from >= to) return null;
  return from === range.from && to === range.to ? range : { from, to };
}

/** Map through consecutive editor steps from the document that owns the range. */
export function mapDocumentCommentAnchor(
  anchor: DocumentCommentAnchor,
  { doc, mapping }: Pick<Transform, 'doc' | 'mapping'>
): DocumentCommentAnchor {
  let range = anchor.range;
  for (let index = mapping.from; range && index < mapping.to; index += 1) {
    range = mapRange(range, mapping.maps[index]);
  }
  if (range && !doc.textBetween(range.from, range.to, '\n').trim()) {
    range = null;
  }
  return range === anchor.range ? anchor : { ...anchor, range };
}
