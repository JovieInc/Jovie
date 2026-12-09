import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { ReviewInboxPin } from '@/lib/ovie/review-inbox/contract';
import { createPilotReviewCase } from '@/lib/ovie/review-inbox/pilot-fixture';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ReviewInboxComparisonArtboard } from './ReviewInboxComparisonArtboard';

const pilotCase = createPilotReviewCase();

function Harness({
  version = 1,
  onAddPin = vi.fn(),
  onClose = vi.fn(),
}: {
  readonly version?: number;
  readonly onAddPin?: (pin: Omit<ReviewInboxPin, 'author'>) => void;
  readonly onClose?: () => void;
}) {
  const [note, setNote] = useState('');
  return (
    <div data-version={version}>
      <ReviewInboxComparisonArtboard
        candidates={pilotCase.candidates}
        activeRevision='v1'
        pins={[]}
        open
        onClose={onClose}
        onAddPin={onAddPin}
        draftNote={note}
        onDraftNoteChange={setNote}
      />
    </div>
  );
}

describe('ReviewInboxComparisonArtboard', () => {
  it('opens a fullscreen dialog with every candidate when shown', () => {
    render(<Harness />);

    expect(
      screen.getByRole('dialog', { name: 'Comparison Artboard' })
    ).toBeInTheDocument();
    expect(screen.getByText(/Candidate A \(v1\)/)).toBeInTheDocument();
    expect(screen.getByText(/Candidate B \(v2\)/)).toBeInTheDocument();
  });

  it('only places a pin once a note is typed', async () => {
    const onAddPin = vi.fn();
    const user = userEvent.setup();
    render(<Harness onAddPin={onAddPin} />);

    const firstCandidate = screen.getByRole('button', {
      name: /Place pin on Candidate A/,
    });
    vi.spyOn(firstCandidate, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 200,
      height: 100,
      right: 200,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    await user.click(firstCandidate);
    expect(onAddPin).not.toHaveBeenCalled();

    const note = screen.getByLabelText(/Pin note/);
    await user.type(note, 'Tighten crop');
    await user.click(firstCandidate);

    expect(onAddPin).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ note: 'Tighten crop', revision: 'v1' })
    );
  });

  it('keeps the typed pin note and its focus across a parent re-render', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Harness />);
    const note = screen.getByLabelText(/Pin note/);
    await user.type(note, 'Tighten crop');
    note.focus();

    rerender(<Harness version={2} />);

    expect(screen.getByLabelText(/Pin note/)).toHaveValue('Tighten crop');
    expect(screen.getByLabelText(/Pin note/)).toHaveFocus();
  });

  it('closes on Escape through the canonical dialog', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

    expect(onClose).toHaveBeenCalled();
  });

  it('has no a11y violations while open', async () => {
    render(<Harness />);
    await expectNoA11yViolations(screen.getByRole('dialog'));
  });
  it('places a pin from the keyboard at the cursor', async () => {
    const onAddPin = vi.fn();
    const user = userEvent.setup();
    render(<Harness onAddPin={onAddPin} />);

    await user.type(screen.getByLabelText(/Pin note/), 'Tighten crop');
    const surface = screen.getByRole('button', {
      name: /Place pin on Candidate A/,
    });
    vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 200,
      height: 100,
      right: 200,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect);
    surface.focus();
    await user.keyboard('{ArrowRight}{Enter}');

    expect(onAddPin).toHaveBeenCalledWith(
      expect.objectContaining({ x: 0.52, y: 0.5, note: 'Tighten crop' })
    );
  });
});
