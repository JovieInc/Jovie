import { z } from 'zod';
import { interactionReferences } from '../../../docs/design-system/motion-effects.json';
import { lintCssSource } from './lint-motion-css.mjs';

const state = z.object({
  element: z
    .string()
    .trim()
    .regex(/^[\w.-]+$/),
  kind: z.enum(['item', 'panel', 'value', 'other']),
  before: z.union([z.boolean(), z.number()]),
  after: z.union([z.boolean(), z.number()]),
  trigger: z.enum(['pointer', 'data', 'keyboard', 'hover', 'other']),
  frequency: z.enum(['occasional', 'rare', 'frequent']),
  treated: z.boolean(),
  easyToMiss: z.boolean(),
});

const motionStates = z.array(state);

function explain(change: z.infer<typeof state>) {
  const { before, after, kind, trigger, frequency } = change;
  if (
    !change.easyToMiss ||
    frequency === 'frequent' ||
    !['pointer', 'data'].includes(trigger)
  )
    return;
  if (before === false && after === true) {
    if (kind === 'item') return 'Item added: identify the new row';
    if (kind === 'panel' && trigger === 'pointer')
      return 'Panel opened: show where the requested controls appeared';
  }
  if (
    kind === 'value' &&
    typeof before === 'number' &&
    typeof after === 'number' &&
    before !== after
  )
    return `Value changed from ${before} to ${after}: identify the updated figure`;
}

export function findMotionOpportunities(input: unknown) {
  const changes = motionStates.parse(input);
  const occupied = new Set(
    changes.filter(change => change.treated).map(change => change.element)
  );
  return changes.flatMap(change => {
    const { element, kind } = change;
    const reason = explain(change);
    if (!reason || occupied.has(element)) return [];
    occupied.add(element);
    const reference = kind === 'value' ? 'update' : 'arrival';
    const { duration, easing } = interactionReferences[reference];
    const css = `transition: opacity var(${duration}) var(${easing});`;
    if (lintCssSource(css, 'apps/web/components/proposal.css').length)
      throw new Error(`Motion lint failed for ${element}`);
    return [{ element, reason, reference, duration, easing, css } as const];
  });
}

export function motionPrompt(
  proposals: ReturnType<typeof findMotionOpportunities>
) {
  if (!proposals.length) return ['- No earned motion. Keep the screen still.'];
  return [
    '- Judge the single fade-in on each changed element against its reference at 0/25/50/75/100% progress. Check the rendered sequence, not a still. Reduced motion: show the final state immediately.',
    ...proposals.map(({ element, reason, reference, css }) => {
      const capture = interactionReferences[reference];
      return `- ${element}: ${reason}. ${css} Compare with ${capture.selector} opacity ${capture.opacityAtQuarters.join('/')}.`;
    }),
  ];
}
