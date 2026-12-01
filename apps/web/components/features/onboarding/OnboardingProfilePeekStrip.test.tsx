import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { OnboardingProfilePeekStrip } from './OnboardingProfilePeekStrip';
import {
  OnboardingProfilePreviewContext,
  useOnboardingProfilePreviewControls,
} from './onboarding-profile-preview';
import {
  EMPTY_ONBOARDING_PROFILE_BUILDER_STATE,
  type OnboardingProfileBuilderState,
} from './onboardingProfileRailState';

vi.mock('next/image', () => ({
  default: (props: { readonly src: string; readonly alt: string }) => (
    <img src={props.src} alt={props.alt} />
  ),
}));

const PREVIEW_STATE: OnboardingProfileBuilderState = {
  ...EMPTY_ONBOARDING_PROFILE_BUILDER_STATE,
  artistConfirmed: true,
  handle: 'testartist',
  artist: {
    id: 'a1',
    name: 'Test Artist',
    url: 'https://open.spotify.com/artist/a1',
    imageUrl: 'https://i.scdn.co/image/test',
  },
};

function InteractivePeek() {
  const controls = useOnboardingProfilePreviewControls();
  return (
    <OnboardingProfilePreviewContext.Provider value={controls}>
      <OnboardingProfilePeekStrip state={PREVIEW_STATE} />
    </OnboardingProfilePreviewContext.Provider>
  );
}

describe('OnboardingProfilePeekStrip', () => {
  it.each([
    { input: 'Enter', key: '{Enter}' },
    { input: 'Space', key: ' ' },
  ])('opens the profile with native $input activation', async ({ key }) => {
    const user = userEvent.setup();
    render(<InteractivePeek />);
    const trigger = screen.getByRole('button', {
      name: /^Open Profile Preview:/,
    });
    expect(trigger).toHaveAccessibleName(
      'Open Profile Preview: Test Artist @testartist Not published'
    );
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveAttribute('aria-controls');
    trigger.focus();
    await user.keyboard(key);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveAttribute('aria-busy', 'true');
    expect(trigger).toHaveTextContent('Opening…');
    expect(trigger.textContent).toBe(
      'Test Artist @testartist Not published · Opening…'
    );
    expect(trigger).toHaveAccessibleName(
      'Open Profile Preview: Test Artist @testartist Not published · Opening…'
    );
  });

  it('opens from the identity row and keeps focus on its single control', async () => {
    const user = userEvent.setup();
    render(<InteractivePeek />);
    const trigger = screen.getByRole('button', {
      name: /^Open Profile Preview:/,
    });
    expect(trigger).toContainElement(screen.getByText('@testartist'));
    await user.click(screen.getByText('Test Artist'));
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveFocus();
  });

  it('renders nothing without a preview artist', () => {
    const { container } = render(
      <OnboardingProfilePeekStrip
        state={EMPTY_ONBOARDING_PROFILE_BUILDER_STATE}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('shows draft identity and not-published honesty without Manage chrome', async () => {
    const { container } = render(
      <OnboardingProfilePeekStrip state={PREVIEW_STATE} />
    );

    expect(screen.getByTestId('onboarding-profile-peek-strip')).toBeVisible();
    expect(screen.getByText('Test Artist')).toBeInTheDocument();
    expect(screen.getByText('@testartist')).toBeInTheDocument();
    expect(screen.getByText('Not published')).toBeInTheDocument();
    expect(screen.queryByText('Preview')).not.toBeInTheDocument();
    expect(screen.queryByText('Manage')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveAccessibleName(
      'Profile Preview. Draft Preview. Not Published.'
    );
    await expectNoA11yViolations(container);
  });
});
