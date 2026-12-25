import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { CopyProofText } from './CopyProofText';

const clipboard = (writeText: () => Promise<void>) => {
  const spy = vi.fn(writeText);
  vi.stubGlobal('navigator', {
    ...globalThis.navigator,
    clipboard: { writeText: spy },
  });
  return spy;
};
afterEach(() => vi.unstubAllGlobals());

it('copies the whole text and says so', async () => {
  const writeText = clipboard(async () => undefined);
  const { container } = render(<CopyProofText text='claim: code-1' />);
  await expectNoA11yViolations(container);
  fireEvent.click(screen.getByRole('button', { name: 'Copy Text' }));
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeVisible();
  expect(writeText).toHaveBeenCalledWith('claim: code-1');
});

it('asks the artist to select the text when copying is refused', async () => {
  clipboard(async () => {
    throw new Error('refused');
  });
  render(<CopyProofText text='claim: code-1' />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy Text' }));
  expect(
    await screen.findByRole('button', { name: 'Select Text To Copy' })
  ).toBeVisible();
  expect(screen.getByTestId('proof-text')).toHaveTextContent('claim: code-1');
});
