import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MarketingCenteredStageHero } from './MarketingCenteredStageHero';

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...props
  }: {
    href: string;
    prefetch?: boolean;
    children: React.ReactNode;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

describe('MarketingCenteredStageHero', () => {
  it('centres copy, one primary CTA and one quiet link above the stage', () => {
    render(
      <MarketingCenteredStageHero
        headingId='t'
        owner='apps/web/components/marketing/MarketingCenteredStageHero.test.tsx'
        title='DSP links'
        support='One outbound link per service.'
        primaryCta={{ href: '/start', label: 'Claim your profile' }}
        quietLink={{ href: '/product', label: 'Product' }}
        stageTestId='stage'
      >
        <p>Live rows</p>
      </MarketingCenteredStageHero>
    );
    const hero = screen.getByTestId('marketing-section-hero');
    expect(hero).toHaveAttribute('data-marketing-variant', 'centered-stage');
    expect(hero).toHaveClass('items-center', 'text-center');
    expect(hero.closest('[data-accent="ion"]')).not.toBeNull();

    const title = within(hero).getByRole('heading', { level: 1 });
    expect(title).toHaveClass('marketing-h1-max-two-lines');
    expect(
      within(hero).getByRole('link', { name: 'Claim your profile' })
    ).toHaveAttribute('href', '/start');
    expect(within(hero).getAllByRole('link')).toHaveLength(2);
    expect(within(hero).getByRole('link', { name: 'Product' })).toHaveClass(
      'marketing-quiet-link',
      'focus-ring-themed'
    );

    const stage = screen.getByTestId('stage');
    expect(
      title.compareDocumentPosition(stage) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(stage).toHaveTextContent('Live rows');
  });

  it('takes a ready-made primary button, such as a tracked download', () => {
    render(
      <MarketingCenteredStageHero
        headingId='t'
        owner='apps/web/components/marketing/MarketingCenteredStageHero.test.tsx'
        title='Download'
        support='One line.'
        primaryCta={<button type='button'>Download for Mac</button>}
        stageTestId='stage'
      >
        <p>App</p>
      </MarketingCenteredStageHero>
    );
    const hero = screen.getByTestId('marketing-section-hero');
    expect(
      within(hero).getByRole('button', { name: 'Download for Mac' })
    ).toBeVisible();
    expect(within(hero).queryAllByRole('link')).toHaveLength(0);
  });

  it('keeps the default opening on the live centred stage', () => {
    render(
      <MarketingCenteredStageHero
        headingId='t'
        owner='apps/web/components/marketing/MarketingCenteredStageHero.test.tsx'
        title='DSP links'
        support='One outbound link per service.'
        primaryCta={{ href: '/start', label: 'Claim your profile' }}
        stageTestId='stage'
      >
        <p>Live rows</p>
      </MarketingCenteredStageHero>
    );
    const hero = screen.getByTestId('marketing-section-hero');
    expect(hero).toHaveAttribute('data-marketing-variant', 'centered-stage');
    expect(hero.closest('.marketing-feature-layout')).toBeNull();
  });

  it.each(['stage', 'route'] as const)(
    'keeps the preferred title break inside the h1 on the %s opening',
    opening => {
      render(
        <MarketingCenteredStageHero
          headingId='t'
          owner='apps/web/components/marketing/MarketingCenteredStageHero.test.tsx'
          title={'Your career.\nOne link.'}
          support='One link per release.'
          primaryCta={{ href: '/start', label: 'Create' }}
          note='Free to start.'
          stageTestId='stage'
          opening={opening}
        >
          <p>Live rows</p>
        </MarketingCenteredStageHero>
      );
      const heading = screen.getByRole('heading', { level: 1 });
      expect(heading).toHaveTextContent('Your career. One link.');
      expect(heading.querySelector('br.marketing-h1-break')).not.toBeNull();
    }
  );

  it('sets the optional note under the buttons', () => {
    render(
      <MarketingCenteredStageHero
        headingId='t'
        owner='apps/web/components/marketing/MarketingCenteredStageHero.test.tsx'
        title='DSP links'
        support='One outbound link per service.'
        primaryCta={{ href: '/start', label: 'Claim your profile' }}
        note='Free to start.'
        stageTestId='stage'
      >
        <p>Live rows</p>
      </MarketingCenteredStageHero>
    );
    const note = screen.getByText('Free to start.');
    expect(note).toHaveClass('text-sm', 'text-tertiary-token');
    const cta = screen.getByRole('link', { name: 'Claim your profile' });
    expect(
      cta.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });
});
