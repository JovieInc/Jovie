import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FaceReviewForm, type FaceReviewResult } from './FaceReviewForm';

describe('FaceReviewForm', () => {
  it('submits an explicit face status for the displayed artwork', async () => {
    const user = userEvent.setup();
    const save = vi
      .fn<
        (
          _previous: FaceReviewResult,
          data: FormData
        ) => Promise<FaceReviewResult>
      >()
      .mockResolvedValue('saved');
    render(<FaceReviewForm artworkKey='current-artwork' save={save} />);

    await user.type(screen.getByLabelText('Face number'), '2');
    await user.selectOptions(
      screen.getByLabelText('Approval status'),
      'approved'
    );
    await user.click(screen.getByRole('button', { name: 'Save face status' }));

    expect(await screen.findByText('Face status saved.')).toBeInTheDocument();
    const submitted = save.mock.calls[0][1];
    expect(Object.fromEntries(submitted)).toEqual({
      artworkKey: 'current-artwork',
      faceNumber: '2',
      status: 'approved',
    });
  });

  it('preserves entered values when a save fails', async () => {
    const user = userEvent.setup();
    render(
      <FaceReviewForm
        artworkKey='current-artwork'
        save={async () => 'failed'}
      />
    );

    const faceNumber = screen.getByLabelText('Face number');
    await user.type(faceNumber, '3');
    await user.click(screen.getByRole('button', { name: 'Save face status' }));

    expect(
      await screen.findByText('Could not save the face status. Try again.')
    ).toBeInTheDocument();
    expect(faceNumber).toHaveValue(3);
  });
});
