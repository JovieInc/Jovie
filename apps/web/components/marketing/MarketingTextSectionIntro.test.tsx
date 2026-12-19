import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { MarketingTextSectionIntro } from './MarketingTextSectionIntro';

describe('MarketingTextSectionIntro', () => {
  it('renders eyebrow, labelled heading and body, start-aligned by default', async () => {
    const { container } = render(
      <section aria-labelledby='intro-heading'>
        <MarketingTextSectionIntro
          body='You see the difference first.'
          eyebrow='Three steps'
          title='Paste. Look. Apply.'
          titleId='intro-heading'
        />
      </section>
    );
    const heading = screen.getByRole('heading', {
      level: 2,
      name: 'Paste. Look. Apply.',
    });
    expect(heading).toHaveAttribute('id', 'intro-heading');
    expect(heading).not.toHaveClass('text-primary-token');
    expect(container.querySelector('section > div')).toHaveClass(
      'mx-auto',
      'max-w-3xl'
    );
    expect(container.querySelector('section > div')).not.toHaveClass(
      'text-center'
    );
    expect(screen.getByText('You see the difference first.')).toBeVisible();
    await expectNoA11yViolations(container);
  });

  it('centers, applies the primary tone and renders children without a body', () => {
    const { container } = render(
      <MarketingTextSectionIntro
        align='center'
        eyebrow='Details'
        title='What ships'
        titleId='details-heading'
        titleTone='primary'
      >
        <button type='button'>Get started</button>
      </MarketingTextSectionIntro>
    );
    expect(container.firstElementChild).toHaveClass('text-center');
    expect(screen.getByRole('heading', { level: 2 })).toHaveClass(
      'text-primary-token'
    );
    expect(container.querySelectorAll('p')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Get started' })).toBeVisible();
  });
});
