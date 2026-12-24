import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ArtistNotificationsProofSection } from './ArtistNotificationsProofSection';
import meta, {
  EmptyPicture,
  LongContent,
  RtlArabic,
} from './ArtistNotificationsProofSection.states.stories';

type Props = ComponentProps<typeof ArtistNotificationsProofSection>;
const props = (story: { args?: Partial<Props> }) =>
  ({ ...meta.args, ...story.args }) as Props;

// Rendered-state and axe coverage; the stamp and picture loading live in
// ArtistNotificationsProofSection.test.tsx.
describe('ArtistNotificationsProofSection states', () => {
  it('renders the headline, one sentence and one named picture, axe-clean', async () => {
    const { container } = render(
      <ArtistNotificationsProofSection {...props({})} />
    );
    expect(
      screen.getByRole('heading', { level: 2, name: meta.args.headline })
    ).toBeInTheDocument();
    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(screen.getByRole('img')).toHaveAccessibleName(/Night Ferry/);
    await expectNoA11yViolations(container);
  });

  it('keeps the copy when there is no picture', async () => {
    const { container } = render(
      <ArtistNotificationsProofSection {...props(EmptyPicture)} />
    );
    expect(
      screen.getByRole('heading', { level: 2, name: meta.args.headline })
    ).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('keeps long copy whole', async () => {
    const { container } = render(
      <ArtistNotificationsProofSection {...props(LongContent)} />
    );
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: props(LongContent).headline,
      })
    ).toBeInTheDocument();
    expect(screen.getByText(props(LongContent).body)).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('renders Arabic copy in a right-to-left document', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <ArtistNotificationsProofSection {...props(RtlArabic)} />
      </div>
    );
    expect(
      screen.getByRole('heading', { level: 2, name: props(RtlArabic).headline })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
