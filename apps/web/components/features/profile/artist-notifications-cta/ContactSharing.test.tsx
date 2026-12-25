import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ContactSharing, NumberField, usePhoneSharing } from './ContactSharing';

const startJoin = vi.fn();
vi.mock('@/lib/queries/useCreateSmsIntentMutation', () => ({
  useCreateSmsIntentMutation: () => ({
    mutate: startJoin,
    data: { intent_id: 'verified-join' },
  }),
  useSmsIntentStatusQuery: () => ({ data: { status: 'confirmed' } }),
}));

function Preferences() {
  const { control, intentId, share } = usePhoneSharing('artist-1');
  return (
    <>
      <ContactSharing
        artistName='Avery'
        showArtistEmailSection
        artistEmailOptIn={false}
        phoneSharing={control}
      />
      <output>{share && intentId}</output>
    </>
  );
}
it('only requests a JOIN after an explicit phone grant and drops proof on opt-out', async () => {
  render(<Preferences />);
  const toggle = screen.getByRole('switch', { name: /share my number with/i });
  expect(toggle).not.toBeChecked();
  expect(
    screen.getByText('They can see it, text or call you directly.')
  ).toBeVisible();
  expect(startJoin).not.toHaveBeenCalled();
  fireEvent.click(toggle);
  expect(startJoin).toHaveBeenCalledWith({ artistId: 'artist-1' });
  await waitFor(() => expect(screen.getByText('verified-join')).toBeVisible());
  expect(
    screen.getByRole('switch', { name: /share my email/i })
  ).not.toBeChecked();
  fireEvent.click(toggle);
  expect(screen.queryByText('verified-join')).toBeNull();
});

it.each([
  { pending: false, checked: false },
  { pending: true },
  { failed: true },
  { offline: true },
  { href: 'sms:+12025550122' },
  { artistName: 'Avery'.repeat(40) },
  { pending: false, checked: true },
])('keeps number verification accessible %j', async props => {
  const { container } = render(
    <NumberField
      artistName='Avery'
      checked
      pending
      toggle={vi.fn()}
      {...props}
    />
  );
  await expectNoA11yViolations(container);
});
it('keeps the independent switches accessible', async () => {
  const { container } = render(<Preferences />);
  await expectNoA11yViolations(container);
});
