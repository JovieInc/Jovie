import { AVATAR_PERSON_RADIUS_CLASSNAME } from '@jovie/ui';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { AudienceMobileCard } from './AudienceMobileCard';
import { member } from './audienceMobileCard.test-fixtures';

describe('AudienceMobileCard', () => {
  it('copies contact details without opening the member details', async () => {
    const user = userEvent.setup();
    const onTap = vi.fn();
    const onAction = vi.fn();
    const { container } = render(
      <AudienceMobileCard
        member={member}
        mode='members'
        onTap={onTap}
        onAction={onAction}
      />
    );
    expect(screen.getByText('1 visit')).toBeInTheDocument();
    const avatar = container.querySelector('[data-slot="app-avatar"]');
    expect(avatar).toHaveClass(AVATAR_PERSON_RADIUS_CLASSNAME);
    expect(avatar?.querySelector('canvas')).toBeInTheDocument();
    expect(avatar?.textContent).toBe('JR');
    expect(avatar).toHaveAttribute('aria-hidden', 'true');

    await user.click(
      screen.getByRole('button', { name: 'Copy contact for Jamie Rivera' })
    );
    expect(onAction).toHaveBeenCalledWith(member);
    expect(onTap).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole('button', { name: 'View details for Jamie Rivera' })
    );
    expect(onTap).toHaveBeenCalledWith(member);
    await expectNoA11yViolations(container);
  });

  it('renders a selected member accessibly', async () => {
    const { container } = render(
      <AudienceMobileCard
        member={member}
        mode='members'
        isSelected
        onTap={vi.fn()}
      />
    );
    expect(
      screen.getByRole('button', { name: 'View details for Jamie Rivera' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /copy contact/i })
    ).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('renders a long RTL name accessibly', async () => {
    const longName = 'موسيقي ذو اسم طويل يحتاج إلى مساحة كافية';
    const { container } = render(
      <div dir='rtl'>
        <AudienceMobileCard
          member={{ ...member, displayName: longName }}
          mode='members'
          onTap={vi.fn()}
        />
      </div>
    );
    expect(
      screen.getByRole('button', { name: `View details for ${longName}` })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('keeps the details action for an anonymous visitor without offering contact copying', async () => {
    const user = userEvent.setup();
    const onTap = vi.fn();
    const anonymous = {
      ...member,
      type: 'anonymous' as const,
      displayName: null,
      email: null,
    };
    const { container } = render(
      <AudienceMobileCard
        member={anonymous}
        mode='members'
        onTap={onTap}
        onAction={vi.fn()}
      />
    );
    expect(
      screen.queryByRole('button', { name: /copy contact/i })
    ).not.toBeInTheDocument();
    const avatar = container.querySelector('[data-slot="app-avatar"]');
    expect(avatar).toHaveClass(AVATAR_PERSON_RADIUS_CLASSNAME);
    expect(avatar?.querySelector('canvas')).toBeInTheDocument();
    expect(avatar?.textContent).toBe('');
    expect(avatar).toHaveAttribute('aria-hidden', 'true');

    await user.click(screen.getByRole('button', { name: /view details/i }));
    expect(onTap).toHaveBeenCalledWith(anonymous);
    await expectNoA11yViolations(container);
  });

  it('shows the recorded tap without an inferred state or stream', () => {
    const { container } = render(
      <AudienceMobileCard
        member={{
          ...member,
          latestActions: [
            {
              label: 'Spotify',
              platform: 'spotify',
              eventType: 'link_clicked',
            },
          ],
        }}
        mode='members'
        onTap={vi.fn()}
      />
    );
    expect(screen.getByText('Tapped a link on Spotify')).toBeVisible();
    expect(container.querySelector('[data-status-cell]')).toBeNull();
    expect(screen.queryByText(/Dormant|played/i)).toBeNull();
  });
});
