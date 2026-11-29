import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { VOICE_PAGE_STEPS, VoicePageContent } from './VoicePageContent';
import voiceMeta, { Web041Voice } from './VoicePageContent.stories';

vi.mock('@/components/features/landing/VoiceDemoVisual', () => ({
  VoiceDemoVisual: () => <div data-testid='voice-demo-visual' />,
}));

describe('VoicePageContent source contract', () => {
  it('preserves the exact route body, consent copy, and CTA destinations', () => {
    const { container } = render(<VoicePageContent />);

    expect(container.querySelectorAll('main')).toHaveLength(0);
    const heading = screen.getByRole('heading', {
      level: 1,
      name: /^Clone your voice\. From any YouTube video\.$/,
    });
    expect(screen.getAllByRole('heading', { level: 1 })).toEqual([heading]);
    expect(heading).toBeVisible();
    expect(heading).toHaveAttribute('id', 'voice-hero-heading');
    expect(screen.getByTestId('marketing-section-hero')).toHaveAttribute(
      'aria-labelledby',
      heading.id
    );
    expect(screen.getByTestId('voice-demo-visual')).toBeInTheDocument();

    const stepArticles = screen.getAllByRole('article');
    expect(stepArticles).toHaveLength(VOICE_PAGE_STEPS.length);
    for (const [index, step] of VOICE_PAGE_STEPS.entries()) {
      expect(
        within(stepArticles[index]).queryByText(/^0\d$/)
      ).not.toBeInTheDocument();
      expect(
        within(stepArticles[index]).getByRole('heading', {
          level: 3,
          name: step.title,
        })
      ).toBeInTheDocument();
      expect(
        within(stepArticles[index]).getByText(step.desc)
      ).toBeInTheDocument();
    }

    expect(
      screen.getByText('Explicit opt-in recorded before any training run.')
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Models stay private to your account until you publish a voice drop\./
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText('Delete or re-train anytime. No lock-in.')
    ).toBeInTheDocument();

    expect(screen.getByTestId('voice-hero-primary-cta')).toHaveAttribute(
      'href',
      APP_ROUTES.START
    );
    expect(screen.getByTestId('voice-trust-cta')).toHaveAttribute(
      'href',
      APP_ROUTES.START
    );
    expect(screen.getByTestId('voice-final-cta')).toHaveAttribute(
      'href',
      APP_ROUTES.START
    );
    expect(screen.getByRole('link', { name: 'See pricing' })).toHaveAttribute(
      'href',
      APP_ROUTES.PRICING
    );
    expect(
      screen.getByRole('link', { name: 'Talk to the team' })
    ).toHaveAttribute('href', APP_ROUTES.SUPPORT);
  });

  it('renders no internal PR references in customer-facing copy', () => {
    const { container } = render(<VoicePageContent />);
    expect(container.textContent).not.toMatch(/PR #?\d{3,}/);
  });

  it('docks the hero on the matte page background with no photo', () => {
    const { container } = render(<VoicePageContent />);
    const hero = container.querySelector(
      '[data-testid="marketing-section-hero"]'
    );
    expect(hero).not.toBeNull();
    expect(hero?.querySelector('[class*="hero-photo"]')).toBeNull();
    expect(container.innerHTML).not.toContain('marketing-hero%2F');
  });

  it('keeps /voice redirected and Storybook on the parked body', () => {
    const routeSource = readFileSync(
      resolve(process.cwd(), 'app/(marketing)/voice/page.tsx'),
      'utf8'
    );
    const componentSource = readFileSync(
      resolve(__dirname, './VoicePageContent.tsx'),
      'utf8'
    );

    // Voice cloning is not built, so /voice redirects home and this body is
    // parked for the Storybook proof until the route mounts it again.
    expect(routeSource).toContain('redirect(APP_ROUTES.HOME);');
    expect(routeSource).not.toContain(
      "from '@/components/organisms/VoicePageContent'"
    );
    expect(routeSource).toContain('export const revalidate = false');
    expect(voiceMeta.component).toBe(VoicePageContent);
    expect(voiceMeta.parameters.pen).toEqual({
      registryId: 'web-041-voice',
      route: '/voice',
      sourceSha: '00895196e53b823bb0311193b4af29f67b8849c1',
      proofScope: 'exact-production-body',
    });
    expect(componentSource).toContain(
      "<Button asChild variant='secondary' className='mt-2'>"
    );
    expect(componentSource).toContain("data-testid='voice-final-cta'");
    expect(Web041Voice).toEqual({});
  });
});

vi.mock('next/link', async () => {
  const { createElement, forwardRef } = await import('react');
  return {
    default: forwardRef<
      HTMLAnchorElement,
      import('react').ComponentProps<'a'> & { prefetch?: boolean }
    >(function PrefetchObservedLink({ prefetch, href, ...props }, ref) {
      return createElement('a', {
        ...props,
        href: href ?? '#',
        ref,
        'data-test-prefetch': String(prefetch),
      });
    }),
  };
});

it('loads all voice auth destinations on intent while retaining public link defaults', () => {
  render(<VoicePageContent />);
  for (const id of [
    'voice-hero-primary-cta',
    'voice-trust-cta',
    'voice-final-cta',
  ]) {
    expect(screen.getByTestId(id)).toHaveAttribute('href', APP_ROUTES.START);
    expect(screen.getByTestId(id)).toHaveAttribute(
      'data-test-prefetch',
      'false'
    );
  }
  for (const name of ['See pricing', 'Talk to the team']) {
    expect(screen.getByRole('link', { name })).toHaveAttribute(
      'data-test-prefetch',
      'undefined'
    );
  }
});
