import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { PageSpecSection } from '@/lib/content-records/page-spec';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { PageSpecSections } from './PageSpecSections';

const hero: PageSpecSection = {
  id: 'hero',
  type: 'hero',
  background: 'base',
  title: 'One link for every release',
  body: 'Share a release once and let listeners pick where to play it.',
  cta: { label: 'Claim your profile', href: '/start' },
};

const form: PageSpecSection = {
  id: 'claim',
  type: 'cta',
  mode: 'form',
  background: 'raised',
  title: 'Start your profile',
  microcopy: 'We only email you when your profile is ready.',
  field: 'email',
  submitLabel: 'Start',
};

describe('PageSpecSections certificate', () => {
  it('keeps typed input across a parent rerender and blur', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<PageSpecSections sections={[hero, form]} />);
    const input = screen.getByLabelText('Email address');

    await user.type(input, 'artist@example.com');
    expect(input).toHaveValue('artist@example.com');

    rerender(<PageSpecSections sections={[hero, form]} />);
    await user.tab();

    expect(screen.getByLabelText('Email address')).toHaveValue(
      'artist@example.com'
    );
  });

  it('submits the single-field form with the typed email', async () => {
    const user = userEvent.setup();
    render(<PageSpecSections sections={[form]} />);

    await user.type(screen.getByLabelText('Email address'), 'fan@example.com');
    await user.click(screen.getByRole('button', { name: 'Start' }));

    const formElement = screen
      .getByRole('button', { name: 'Start' })
      .closest('form');
    expect(formElement).toHaveAttribute('action', '/start');
    expect(formElement).toHaveAttribute('method', 'get');
    expect(screen.getByLabelText('Email address')).toHaveValue(
      'fan@example.com'
    );
  });

  it('renders the CTA link with its href', () => {
    render(<PageSpecSections sections={[hero]} />);

    expect(
      screen.getByRole('link', { name: 'Claim your profile' })
    ).toHaveAttribute('href', '/start');
  });

  it('has no axe violations for the hero and feature list', async () => {
    const { container } = render(
      <PageSpecSections
        sections={[
          hero,
          {
            id: 'features',
            type: 'feature-list',
            background: 'raised',
            title: 'What you get',
            items: [
              {
                id: 'remembered',
                title: 'Remembered choice',
                body: 'Listeners keep their streaming service on every release.',
                icon: 'link',
              },
              {
                id: 'analytics',
                title: 'Link analytics',
                body: 'See which sources send listeners to each release.',
              },
            ],
          },
        ]}
      />
    );

    await expectNoA11yViolations(container);
  });

  it('has no axe violations for the form section', async () => {
    const { container } = render(<PageSpecSections sections={[form]} />);
    await expectNoA11yViolations(container);
  });
});
