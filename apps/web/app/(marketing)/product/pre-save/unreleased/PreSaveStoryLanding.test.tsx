import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { PRE_SAVE_STORY as copy } from '@/components/marketing/storybook/preSaveStoryCopy';
import { PRE_SAVE_COPY } from '@/data/preSaveCopy';
import PreSavePage from '../page';
import { PreSaveStoryLanding } from './PreSaveStoryLanding';

afterEach(cleanup);

it('keeps the public route on PreSaveLanding until real release-day delivery (JOV-9887)', () => {
  const { container } = render(<PreSavePage />);
  expect(screen.getByTestId('marketing-section-hero')).toHaveAttribute(
    'data-marketing-owner',
    'apps/web/app/(marketing)/product/pre-save/PreSaveLanding.tsx'
  );
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
    PRE_SAVE_COPY.headline
  );
  expect(container).not.toHaveTextContent(copy.headline.join(' '));
  expect(container).not.toHaveTextContent(copy.comparison.join(' '));
});

it('keeps the audience claims together and explains the native alternative before saying no', () => {
  expect(copy.headline.join(' ')).toBe(
    'Every pre-save becomes a fan you can reach again.'
  );
  expect(copy.cards[1].points[1]).toBe('You know who');
  expect(copy.faq[0].answer).toMatch(
    /^A native pre-save .* So no, it isn't a native pre-save, and that's on purpose\.$/
  );
  expect(copy.release).toMatchObject({
    title: 'Paper Satellites',
    artist: 'Ivo Lindqvist',
  });
});

it('renders all four answers without disclosure controls and matches the FAQ schema', () => {
  const { container } = render(<PreSaveStoryLanding />);
  expect(copy.faq).toHaveLength(4);
  for (const { question, answer } of copy.faq) {
    expect(screen.getByRole('heading', { name: question })).toBeVisible();
    expect(screen.getByText(answer)).toBeVisible();
  }
  const schema = JSON.parse(
    container.querySelector('script[type="application/ld+json"]')
      ?.textContent ?? ''
  );
  expect(schema['@type']).toBe('FAQPage');
  expect(schema.mainEntity).toEqual(
    copy.faq.map(({ question, answer }) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer },
    }))
  );
  expect(
    screen.getAllByRole('link', { name: 'Claim your profile' })
  ).toHaveLength(2);
});
