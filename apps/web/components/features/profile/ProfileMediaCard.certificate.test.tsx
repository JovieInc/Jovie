import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AnchorHTMLAttributes, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ProfileMediaCard } from './ProfileMediaCard';

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...rest
  }: AnchorHTMLAttributes<HTMLAnchorElement> & {
    readonly children: ReactNode;
    readonly href: string;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('@/components/atoms/ImageWithFallback', () => ({
  ImageWithFallback: ({
    alt,
    src,
  }: {
    readonly alt: string;
    readonly src?: string | null;
  }) => <img alt={alt} src={src ?? undefined} />,
}));

describe('ProfileMediaCard certificate', () => {
  it('runs the action and secondary action handlers', async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    const onSecondary = vi.fn();
    render(
      <ProfileMediaCard
        eyebrow='New release'
        title='The Deep End'
        imageAlt='The Deep End artwork'
        action={{ label: 'Listen now', onClick: onAction, icon: 'Play' }}
        secondaryAction={{ label: 'Get alerts', onClick: onSecondary }}
      />
    );

    await user.click(screen.getByRole('button', { name: /Listen now/i }));
    await user.click(screen.getByRole('button', { name: /Get alerts/i }));

    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onSecondary).toHaveBeenCalledTimes(1);
  });

  it('keeps a disabled action inert', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <ProfileMediaCard
        eyebrow='New release'
        title='The Deep End'
        imageAlt='The Deep End artwork'
        action={{ label: 'Sold out', onClick, disabled: true }}
      />
    );

    const soldOut = screen.getByText('Sold out').closest('[aria-disabled]');
    expect(soldOut).toHaveAttribute('aria-disabled', 'true');
    await user.click(screen.getByText('Sold out'));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('has no axe violations in the populated state', async () => {
    const { container } = render(
      <ProfileMediaCard
        eyebrow='New release'
        title='The Deep End'
        subtitle='Release plan, profile, and fan alert are ready.'
        imageUrl='/images/avatars/tim-white.jpg'
        imageAlt='The Deep End artwork'
        countdown={{
          targetDate: '2026-09-04T16:00:00.000Z',
          now: new Date('2026-09-03T16:00:00.000Z'),
          label: 'Launches in',
        }}
        datePill={{ month: 'SEP', day: '04', meta: 'Single' }}
        status={{ label: 'Almost gone', tone: 'orange' }}
        action={{
          label: 'Listen now',
          href: '/timwhite/the-deep-end',
          icon: 'Play',
          showChevron: true,
          external: false,
        }}
        secondaryAction={{ label: 'Get alerts', href: '/timwhite?subscribe=1' }}
      />
    );

    await expectNoA11yViolations(container);
  });

  it('has no axe violations with no artwork or actions', async () => {
    const { container } = render(
      <ProfileMediaCard
        eyebrow='New release'
        title='Next release'
        imageAlt='Next release artwork'
        imageUrl={null}
      />
    );

    await expectNoA11yViolations(container);
  });
});
