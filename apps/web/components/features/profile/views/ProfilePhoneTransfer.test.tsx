import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PROFILE_PHONE_TRANSFER_MEDIA_QUERY } from '../contracts';
import { ProfilePhoneTransfer } from './ProfilePhoneTransfer';

vi.mock('@/components/molecules/QRCode', () => ({
  QRCode: ({ data, label }: Readonly<{ data: string; label: string }>) => (
    <output aria-label={label}>{data}</output>
  ),
}));

describe('ProfilePhoneTransfer', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([false, true])(
    'offers phone transfer only when the desktop media query matches (%s)',
    matches => {
      vi.stubGlobal(
        'matchMedia',
        vi.fn(query => ({
          matches: matches && query === PROFILE_PHONE_TRANSFER_MEDIA_QUERY,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }))
      );
      render(<ProfilePhoneTransfer handle='unfazed' />);
      if (!matches) {
        expect(
          screen.queryByRole('button', { name: 'Open On Phone' })
        ).toBeNull();
        return;
      }

      const trigger = screen.getByRole('button', { name: 'Open On Phone' });
      const code = () =>
        screen.queryByLabelText('Scan To Open This Profile On Your Phone');
      expect(trigger).toHaveAttribute('data-variant', 'tertiary');
      expect(trigger).toHaveAttribute('aria-expanded', 'false');
      expect(code()).toBeNull();
      fireEvent.click(trigger);
      expect(trigger).toHaveAttribute('aria-expanded', 'true');
      expect(code()).toHaveTextContent(`${globalThis.location.origin}/unfazed`);
      fireEvent.click(trigger);
      expect(trigger).toHaveAttribute('aria-expanded', 'false');
      expect(code()).toBeNull();
    }
  );
});
