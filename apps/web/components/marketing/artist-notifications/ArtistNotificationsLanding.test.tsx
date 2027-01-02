import { render, screen, within } from '@testing-library/react';
import type { ImgHTMLAttributes } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ARTIST_NOTIFICATIONS_COPY } from '@/data/artistNotificationsCopy';
import { ARTIST_NOTIFICATIONS_SECTION_TEST_IDS as ids } from '@/data/artistNotificationsPageOrder';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ArtistNotificationsLanding } from './ArtistNotificationsLanding';
import {
  LongContentHero,
  RtlArabic,
} from './ArtistNotificationsLanding.states.stories';
import {
  ArtistNotificationsCountdown,
  ArtistNotificationsInboxProof,
} from './ArtistNotificationsProductProof';

// next/image with `priority` asks React DOM to preload by a srcset selector
// longer than jsdom's selector limit; image loading is not under test here.
vi.mock('next/image', () => ({
  default: ({
    fill: _fill,
    priority: _priority,
    quality: _quality,
    placeholder: _placeholder,
    blurDataURL: _blurDataURL,
    unoptimized: _unoptimized,
    loader: _loader,
    ...props
  }: ImgHTMLAttributes<HTMLImageElement> & Record<string, unknown>) => (
    <img {...props} alt={typeof props.alt === 'string' ? props.alt : ''} />
  ),
}));

function sectionWrapper(): HTMLElement {
  const hero = screen.getByTestId(ids.hero);
  const wrapper = hero.parentElement;
  if (!wrapper) throw new Error('hero has no wrapper');
  return wrapper;
}

describe('ArtistNotificationsLanding', () => {
  it('renders the standalone proofs without actionable subscription controls', () => {
    render(
      <>
        <ArtistNotificationsInboxProof />
        <ArtistNotificationsCountdown />
      </>
    );

    expect(screen.getByRole('status')).toHaveTextContent('Check your email');
    expect(
      screen.getByRole('img', { name: /Paper Satellites/ })
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('renders every section in order on the semantic page canvas', async () => {
    const { container } = render(
      <ArtistNotificationsLanding copy={ARTIST_NOTIFICATIONS_COPY} />
    );

    const wrapper = sectionWrapper();
    expect(wrapper).toHaveClass('bg-base', 'text-primary-token');
    expect(wrapper.className).not.toMatch(/\bbg-black\b/);
    const order = [...wrapper.children].map(child =>
      child.getAttribute('data-testid')
    );
    expect(order).toEqual([
      ids.hero,
      ids.email,
      ids.confirm,
      ids.countdown,
      ids.audience,
      ids.close,
    ]);
    await expectNoA11yViolations(container, { iframes: false });
  });

  it('shows the product steps without offering a real subscription', () => {
    render(<ArtistNotificationsLanding copy={ARTIST_NOTIFICATIONS_COPY} />);

    const email = within(screen.getByTestId(ids.email)).getByTitle(
      'Turn on Jovie Alerts for Ivo Lindqvist'
    );
    expect(email).toHaveAttribute('sandbox', '');
    expect(email.getAttribute('srcdoc')).toContain('Open Artist Page');
    expect(email.getAttribute('srcdoc')).not.toMatch(/href=/);

    const confirmation = within(screen.getByTestId(ids.confirm));
    expect(confirmation.getAllByRole('img')).toHaveLength(1);
    expect(confirmation.getByRole('status')).toHaveTextContent(
      'Check your email'
    );
    expect(confirmation.queryByRole('button')).not.toBeInTheDocument();

    const countdown = within(screen.getByTestId(ids.countdown));
    const preview = countdown.getByRole('img', { name: /Paper Satellites/ });
    expect(preview.querySelector('button')?.closest('[inert]')).not.toBeNull();
    expect(countdown.getByTestId('release-countdown')).toBeInTheDocument();
    const audience = within(screen.getByTestId(ids.audience));
    expect(
      audience.getByRole('region', { name: '1,204 people' })
    ).toBeInTheDocument();
    expect(
      audience.getByRole('img', { name: /last 90 days/ })
    ).toBeInTheDocument();
  });

  it('keeps a long hero headline whole', async () => {
    const copy = LongContentHero.args?.copy ?? ARTIST_NOTIFICATIONS_COPY;
    const { container } = render(<ArtistNotificationsLanding copy={copy} />);

    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent(copy.hero.headline);
    await expectNoA11yViolations(container, { iframes: false });
  });

  it('renders Arabic hero copy in a right-to-left document', async () => {
    const copy = RtlArabic.args?.copy ?? ARTIST_NOTIFICATIONS_COPY;
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <ArtistNotificationsLanding copy={copy} />
      </div>
    );

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'مكان واحد لتسجيل المستمعين.'
    );
    await expectNoA11yViolations(container, { iframes: false });
  });
});
