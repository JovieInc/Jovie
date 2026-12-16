import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ProfilePhoneTransfer } from './ProfilePhoneTransfer';

describe('ProfilePhoneTransfer certificate', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    { handle: 'the-extraordinary-midnight-radio-orchestra', dir: 'ltr' },
    { handle: 'فنان-طويل-الاسم', dir: 'rtl' },
  ])(
    'keeps the $dir disclosure accessible when collapsed and expanded',
    async ({ handle, dir }) => {
      vi.stubGlobal(
        'matchMedia',
        vi.fn(() => ({
          matches: true,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }))
      );
      const user = userEvent.setup();
      const { container } = render(
        <div dir={dir}>
          <ProfilePhoneTransfer handle={handle} />
        </div>
      );

      await expectNoA11yViolations(container);
      await user.tab();
      const phone = screen.getByRole('button', { name: 'Open On Phone' });
      expect(phone).toHaveFocus();
      await user.keyboard('{Enter}');
      expect(
        await screen.findByRole('img', {
          name: 'Scan To Open This Profile On Your Phone',
        })
      ).toBeVisible();
      expect(phone).toHaveFocus();
      await expectNoA11yViolations(container);
      await user.keyboard('{Enter}');
      expect(phone).toHaveAttribute('aria-expanded', 'false');
      expect(phone).toHaveFocus();
    }
  );
});
