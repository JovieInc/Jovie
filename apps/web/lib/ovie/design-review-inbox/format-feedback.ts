import type {
  ReviewInboxPin,
  ReviewInboxStroke,
} from '@/lib/ovie/review-inbox/contract';
import type { DesignReviewInboxItem } from './contract';

export interface DesignReviewFeedbackDraft {
  readonly pins: readonly Omit<ReviewInboxPin, 'author'>[];
  readonly strokes: readonly Omit<ReviewInboxStroke, 'author'>[];
  readonly notes?: string;
}

function pct(value: number): string {
  return `${Math.round(value * 100)}%`;
}

/** Founder-facing markdown posted to Linear and the linked PR. */
export function formatDesignReviewFeedbackMarkdown(
  item: DesignReviewInboxItem,
  draft: DesignReviewFeedbackDraft,
  origin: string
): string {
  const lines: string[] = [
    '## Design review (Ovie)',
    '',
    `Surface: ${item.title} · ${item.viewport}`,
    `Route: \`${item.route}\``,
    `Capture: ${item.captureLabel}`,
    `Inbox: ${origin}/app/ov/design-review?item=${encodeURIComponent(item.id)}`,
  ];
  if (item.pr) {
    lines.push(`PR: [JovieInc/Jovie#${item.pr.number}](${item.pr.url})`);
  }
  lines.push('');

  if (draft.pins.length) {
    lines.push('### Pins');
    draft.pins.forEach((pin, index) => {
      lines.push(
        `${index + 1}. (${pct(pin.x)}, ${pct(pin.y)}) — ${pin.note.trim()}`
      );
    });
    lines.push('');
  }

  if (draft.strokes.length) {
    lines.push(
      `### Markup`,
      `${draft.strokes.length} freehand stroke${draft.strokes.length === 1 ? '' : 's'} on this capture (normalized coordinates on immutable bytes).`,
      ''
    );
  }

  const note = draft.notes?.trim();
  if (note) {
    lines.push('### Notes', note, '');
  }

  lines.push(
    '_Posted from Ovie Design Review Inbox. Annotations bind to capture digest + revision._'
  );
  return lines.join('\n');
}
