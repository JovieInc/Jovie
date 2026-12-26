import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { Message } from './Message';
import meta, { Unsubscribe } from './Message.stories';

it('opens the public page from the preview', async () => {
  const { container } = render(<Message {...meta.args} />);
  expect(screen.getByRole('link', { name: /Open Page for/ })).toHaveAttribute(
    'href',
    meta.args.primary.href
  );
  await expectNoA11yViolations(container);
});
it('offers a quiet exit and posts only on explicit submit', async () => {
  const { container } = render(
    <Message {...meta.args} {...Unsubscribe.args} />
  );
  const submit = vi.fn((event: Event) => event.preventDefault());
  container.addEventListener('submit', submit);
  expect(screen.getByRole('link', { name: 'Keep Them' })).toHaveAttribute(
    'href',
    meta.args.primary.href
  );
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Unsubscribe' }));
  expect(submit).toHaveBeenCalledTimes(1);
  await expectNoA11yViolations(container);
});
