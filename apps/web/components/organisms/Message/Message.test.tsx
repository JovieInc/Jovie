import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { renderStandalonePage } from '@/lib/html/standalone-page';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { Message } from './Message';
import meta, { Unsubscribe } from './Message.stories';

it('matches the email document and opens the public page from the preview', async () => {
  const { container } = render(<Message {...meta.args} />);
  const html = new DOMParser().parseFromString(
    renderStandalonePage(meta.args),
    'text/html'
  );
  const links = (root: ParentNode) =>
    Array.from(root.querySelectorAll('a'), el => el.getAttribute('href'));
  expect(links(container)).toEqual(links(html));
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
