import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ProofForm } from './ProofForm';

it('sends the shown code with the place the artist picked', async () => {
  const sendProofAction = vi.fn(
    async (_code: string, _formData: FormData) => undefined
  );
  const { container } = render(
    <ProofForm
      handle='mid'
      code='code-1'
      expiresAt={new Date('2027-01-07T08:00:00.000Z')}
      sendProofAction={sendProofAction}
    />
  );
  await expectNoA11yViolations(container);
  expect(screen.getByTestId('proof-text')).toHaveTextContent('code-1');
  expect(container).toHaveTextContent('This code works until January 7.');

  await userEvent.click(screen.getByRole('radio', { name: /Instagram/ }));
  await userEvent.click(
    screen.getByRole('button', { name: 'I Added The Text' })
  );
  await waitFor(() => expect(sendProofAction).toHaveBeenCalledTimes(1));
  const [code, formData] = sendProofAction.mock.calls[0]!;
  expect(code).toBe('code-1');
  expect(formData.get('place')).toBe('instagram_bio');
});
