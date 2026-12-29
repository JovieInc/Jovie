import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { GetCodeForm } from './GetCodeForm';

it('asks for a code once per press', async () => {
  const getCodeAction = vi.fn(async () => undefined);
  const { container } = render(<GetCodeForm getCodeAction={getCodeAction} />);
  await expectNoA11yViolations(container);
  await userEvent.click(screen.getByRole('button', { name: 'Get Code' }));
  await waitFor(() => expect(getCodeAction).toHaveBeenCalledTimes(1));
});
