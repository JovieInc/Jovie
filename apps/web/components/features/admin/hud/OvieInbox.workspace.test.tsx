import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { LINEAR_REAL_UPLOAD_PATH } from '@/lib/ovie/linear-inbox-body.fixtures';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { OvieInbox } from './OvieInbox';
import { OvieInboxQueueList } from './OvieInboxQueueList';
import {
  OVIE_INBOX_FIXTURE_CASES as cases,
  OVIE_INBOX_FIXTURE_NOW as now,
} from './OvieInboxQueueList.fixtures';
import { OvieInboxWorkspace } from './OvieInboxWorkspace';

vi.mock('next/dynamic', async () => {
  const { OvieInboxBody } =
    await vi.importActual<typeof import('./OvieInboxBody')>('./OvieInboxBody');
  return { default: () => OvieInboxBody };
});
vi.mock(
  '@/components/features/opportunity-inbox/FounderReviewRecorder',
  () => ({ FounderReviewRecorder: () => null })
);

const END = 'The last line of a long document.';
const issue = (n: number, description: string) => ({
  id: `ask-${n}`,
  identifier: `JOV-${n}`,
  title: `Ask ${n}`,
  description,
  priority: 2,
  createdAt: `2026-12-0${n}T00:00:00Z`,
  url: `https://linear.app/jovie/issue/JOV-${n}`,
  stateType: 'backlog',
});

function mount() {
  const fetcher = vi.fn(async (url: string) => {
    if (url === '/api/ovie/inbox')
      return Response.json({ cases: [], issues: [] });
    if (url === '/api/admin/design-lab/proposals')
      return Response.json({ proposals: [] });
    return Response.json({
      observation: 'ok',
      issues: [
        issue(
          1,
          `![homepage](https://uploads.linear.app/${LINEAR_REAL_UPLOAD_PATH}?signature=x)`
        ),
        issue(2, `${'Context for the decision. '.repeat(80)}\n\n${END}`),
        issue(3, 'Third'),
      ],
    });
  });
  vi.stubGlobal('fetch', fetcher);
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <OvieInbox showQueue />
    </QueryClientProvider>
  );
}

afterEach(() => vi.unstubAllGlobals());

it('lists every case beside the selected document with its image inline', async () => {
  const { container } = mount();
  const list = await screen.findByRole('list', { name: 'Open Cases' });
  expect(within(list).getAllByRole('button')).toHaveLength(3);
  const reader = screen.getByRole('region', { name: 'Inbox Document' });
  expect(reader).not.toContainElement(list);
  // Once, in the document: not repeated as evidence.
  const images = reader.querySelectorAll('img');
  expect(images).toHaveLength(1);
  expect(images[0]?.getAttribute('src')).toBe(
    `/api/admin/hud/linear-upload/${LINEAR_REAL_UPLOAD_PATH}`
  );
  expect(within(reader).getByRole('link', { name: 'JOV-1' })).toHaveAttribute(
    'href',
    'https://linear.app/jovie/issue/JOV-1'
  );
  await expectNoA11yViolations(container);
});

it('reads the whole document in place and moves through cases by keyboard', async () => {
  const user = userEvent.setup();
  mount();
  const first = await screen.findByRole('button', { name: 'Ask 1' });
  first.focus();
  await user.keyboard('{ArrowDown}');
  expect(screen.getByRole('button', { name: 'Ask 2' })).toHaveFocus();
  expect(screen.getByTestId('ovie-inbox-decision')).toHaveTextContent(END);
  // The decision stays reachable outside the scrolling document.
  expect(screen.getByTestId('ovie-inbox-scrollport')).not.toContainElement(
    screen.getByRole('button', { name: 'Mark done' })
  );
  await user.keyboard('{ArrowUp}{ArrowUp}');
  expect(first).toHaveFocus();
});

it('shows one pane at a time on narrow screens', async () => {
  const user = userEvent.setup();
  mount();
  const row = await screen.findByRole('button', { name: 'Ask 3' });
  const list = screen.getByTestId('ovie-inbox-list-pane');
  const reader = screen.getByTestId('ovie-inbox-document-pane');
  expect(reader).toHaveClass('hidden');
  await user.click(row);
  expect(list).toHaveClass('hidden');
  expect(reader).not.toHaveClass('hidden');
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(list).not.toHaveClass('hidden');
});

it('shows each case with its source, first words and age', () => {
  render(
    <OvieInboxQueueList
      cases={cases}
      selectedId={cases[0]?.id}
      now={now}
      onSelect={vi.fn()}
      onOpen={vi.fn()}
    />
  );
  const row = screen.getByRole('button', { name: cases[0]?.title });
  expect(row).not.toHaveAttribute('aria-label');
  expect(row).toHaveAttribute('aria-current', 'true');
  expect(row).toHaveTextContent('Linear · The homepage draft is ready.');
  expect(row).toHaveTextContent('5h');
});

it('shows source trouble in the open pane when there is nothing to list', () => {
  render(
    <OvieInboxWorkspace
      cases={[]}
      now={now}
      busy={false}
      loading={false}
      issueHref={null}
      initiallyOpen={false}
      sourceIssues='Linear could not be loaded.'
      onSelect={vi.fn()}
      onSkip={vi.fn()}
      onRefresh={vi.fn()}
    >
      Nothing is waiting on you.
    </OvieInboxWorkspace>
  );
  expect(screen.getByTestId('ovie-inbox-document-pane')).toHaveTextContent(
    'Linear could not be loaded.'
  );
  expect(screen.getByTestId('ovie-inbox-document-pane')).not.toHaveClass(
    'hidden'
  );
});
