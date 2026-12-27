import { render, screen } from '@testing-library/react';
import { use } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type { ProfileUtilities } from './contracts';
import { PublicProfileUtilities } from './PublicProfileUtilities';
import { ProfilePhoneTransferContext } from './profile-phone-transfer-context';

const artistName = 'The Extraordinary Midnight Radio Orchestra';

function MenuScope() {
  return <p>{use(ProfilePhoneTransferContext) ?? 'No phone utility'}</p>;
}

describe('PublicProfileUtilities', () => {
  beforeAll(async () => {
    await import('@/components/features/ask-jovie/AskJovieWidget');
  });

  it.each([
    { utilities: undefined, phone: false, ask: false },
    { utilities: 'phone', phone: true, ask: false },
    { utilities: 'phone-and-ask', phone: true, ask: true },
  ] satisfies { utilities?: ProfileUtilities; phone: boolean; ask: boolean }[])(
    'scopes utilities for $utilities without adding a floating phone button',
    async ({ utilities, phone, ask }) => {
      const { container } = render(
        <div dir='rtl'>
          <PublicProfileUtilities
            handle='unfazed'
            artistName={artistName}
            utilities={utilities}
          >
            <MenuScope />
          </PublicProfileUtilities>
        </div>
      );
      expect(
        screen.getByText(phone ? 'unfazed' : 'No phone utility')
      ).toBeInTheDocument();
      const name = `Ask Jovie about ${artistName}`;
      if (ask) {
        expect(await screen.findByRole('button', { name })).toBeInTheDocument();
      } else {
        expect(screen.queryByRole('button', { name })).toBeNull();
      }
      expect(
        screen.queryByRole('button', { name: 'Open On Phone' })
      ).toBeNull();
      await expectNoA11yViolations(container);
    }
  );
});
