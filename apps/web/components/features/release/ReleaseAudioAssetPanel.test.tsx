import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ReleaseAudioAssetPanel } from './ReleaseAudioAssetPanel';

vi.mock('@/hooks/useJovieAuth', () => ({
  useAuthSafe: () => ({ user: { id: 'user-1' } }),
}));
vi.mock('@vercel/blob/client', () => ({ uploadPresigned: vi.fn() }));
vi.mock('./AudioWaveformEditor', () => ({
  AudioWaveformEditor: () => <div data-testid='mock-waveform-editor' />,
}));

describe('ReleaseAudioAssetPanel', () => {
  it('opens the file picker from the drop zone', async () => {
    const user = userEvent.setup();
    render(
      <ReleaseAudioAssetPanel
        releaseId='release-1'
        releaseTitle='Skyline Dreams'
      />
    );

    const input = screen.getByLabelText(
      'Upload audio for Skyline Dreams'
    ) as HTMLInputElement;
    const clickSpy = vi.spyOn(input, 'click').mockImplementation(() => {});

    await user.click(screen.getByRole('button', { name: /Drop audio/i }));

    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('keeps the drop zone disabled for a read-only release', () => {
    render(
      <ReleaseAudioAssetPanel
        releaseId='release-1'
        releaseTitle='Skyline Dreams'
        isEditable={false}
      />
    );

    expect(screen.getByRole('button', { name: /Drop audio/i })).toBeDisabled();
  });

  it('has no axe violations with the drop zone', async () => {
    const { container } = render(
      <ReleaseAudioAssetPanel
        releaseId='release-1'
        releaseTitle='Skyline Dreams'
      />
    );
    await expectNoA11yViolations(container);
  });

  it('has no axe violations with attached audio', async () => {
    const { container } = render(
      <ReleaseAudioAssetPanel
        releaseId='release-1'
        releaseTitle='Skyline Dreams'
        previewUrl='/test-fixtures/e2e-track-silence.wav'
        durationMs={504}
      />
    );
    await expectNoA11yViolations(container);
  });
});
