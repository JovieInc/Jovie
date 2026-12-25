import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OnboardingClaimHandoffProvider } from '@/hooks/useOnboardingClaimHandoff';
import {
  POST_KEEP_ENRICHMENT_STORAGE_KEY,
  readPostKeepEnrichmentNotes,
} from '@/lib/onboarding/post-keep-enrichment-notes';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { OnboardingIntakeLinkForm } from './OnboardingIntakeLinkForm';

function renderForm(onRetryClaim = vi.fn()) {
  const view = render(
    <OnboardingClaimHandoffProvider
      status='intake-required'
      onRetryClaim={onRetryClaim}
    >
      <OnboardingIntakeLinkForm />
    </OnboardingClaimHandoffProvider>
  );
  return { ...view, onRetryClaim };
}

describe('OnboardingIntakeLinkForm (JOV-17919)', () => {
  beforeEach(() => {
    globalThis.sessionStorage.removeItem(POST_KEEP_ENRICHMENT_STORAGE_KEY);
  });

  it('holds an empty or unsupported link with one hint and no retry', async () => {
    const { container, onRetryClaim } = renderForm();
    const input = screen.getByLabelText('Profile Link');

    fireEvent.click(screen.getByRole('button', { name: 'Save Request' }));
    expect(
      screen.getByText('Use an Instagram or TikTok profile link.')
    ).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'https://example.com/me' } });
    expect(
      screen.queryByText('Use an Instagram or TikTok profile link.')
    ).toBeNull();
    fireEvent.submit(screen.getByTestId('onboarding-intake-link-form'));
    expect(
      screen.getByText('Use an Instagram or TikTok profile link.')
    ).toBeInTheDocument();
    expect(onRetryClaim).not.toHaveBeenCalled();
    expect(readPostKeepEnrichmentNotes()).toBeNull();
    await expectNoA11yViolations(container);
  });

  it.each([
    ['https://www.instagram.com/dogfood', 'instagram'],
    ['https://www.tiktok.com/@dogfood', 'tiktok'],
  ])('saves %s as the %s link and retries the claim', (url, platform) => {
    const { onRetryClaim } = renderForm();

    fireEvent.change(screen.getByLabelText('Profile Link'), {
      target: { value: `  ${url}  ` },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Request' }));

    expect(onRetryClaim).toHaveBeenCalledTimes(1);
    expect(readPostKeepEnrichmentNotes()).toMatchObject({
      platform,
      socialUrl: url,
    });
  });

  it('restores a link saved earlier in this session', () => {
    globalThis.sessionStorage.setItem(
      POST_KEEP_ENRICHMENT_STORAGE_KEY,
      JSON.stringify({
        platform: 'instagram',
        socialUrl: 'https://www.instagram.com/dogfood',
      })
    );
    renderForm();
    expect(screen.getByLabelText('Profile Link')).toHaveValue(
      'https://www.instagram.com/dogfood'
    );
  });

  it('keeps the typed link and focus across a parent rerender and Escape', async () => {
    const user = userEvent.setup();
    const onRetryClaim = vi.fn();
    const tree = (
      <OnboardingClaimHandoffProvider
        status='intake-required'
        onRetryClaim={onRetryClaim}
      >
        <OnboardingIntakeLinkForm />
      </OnboardingClaimHandoffProvider>
    );
    const { rerender } = render(tree);
    const input = screen.getByLabelText('Profile Link');

    await user.type(input, 'https://www.instagram.com/dogfood');
    rerender(tree);
    await user.keyboard('{Escape}');

    expect(screen.getByLabelText('Profile Link')).toHaveValue(
      'https://www.instagram.com/dogfood'
    );
    expect(screen.getByLabelText('Profile Link')).toHaveFocus();
    expect(onRetryClaim).not.toHaveBeenCalled();
  });
});
