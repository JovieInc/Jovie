import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { makeAudiencePerson } from '@/features/dashboard/audience/AudienceOverview.fixtures';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { AudienceLastCell } from './AudienceLastCell';
import { NowMsProvider } from './NowMsContext';

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

function renderCell(lastSeenAt: string | null, dir?: 'rtl') {
  return render(
    <NowMsProvider>
      <div dir={dir}>
        <AudienceLastCell lastSeenAt={lastSeenAt} />
      </div>
    </NowMsProvider>
  );
}

describe('AudienceLastCell certificate', () => {
  it.each([
    [10_000, '0'],
    [5 * 60_000, '5'],
    [3 * 60 * 60_000, '3'],
    [4 * 24 * 60 * 60_000, String(new Date(ago(4 * 86400000)).getDate())],
  ])('formats %ims ago as %s', async (ms, label) => {
    const { container } = renderCell(ago(ms));
    expect(await screen.findByText(label)).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('renders an em dash when the fan was never seen or the date is invalid', async () => {
    const never = renderCell(null);
    expect(screen.getByText('—')).toBeInTheDocument();
    await expectNoA11yViolations(never.container);
    never.unmount();

    renderCell('not-a-date');
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('renders an em dash before the client clock mounts', () => {
    render(<AudienceLastCell lastSeenAt={ago(5 * 60_000)} />);
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('renders inside an RTL document', async () => {
    const { container } = renderCell(ago(2 * 60 * 60_000), 'rtl');
    expect(await screen.findByText('2')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('omits the meter and its accessible count without a measurement', () => {
    const { container } = render(
      <AudienceLastCell
        member={{ ...makeAudiencePerson(0), visits: 0, referrerHistory: [] }}
      />
    );
    expect(screen.queryByRole('img')).toBeNull();
    expect(container.querySelector('time')).toBeInTheDocument();
  });

  it('uses exact visit counts and only the original referrer', () => {
    const createdAt = ago(300000);
    const member = {
      ...makeAudiencePerson(0),
      createdAt,
      lastSeenAt: createdAt,
      visits: 17,
      referrerHistory: [{ timestamp: ago(1), url: 'https://instagram.com' }],
    };
    const { rerender } = render(
      <NowMsProvider>
        <AudienceLastCell lastSeenAt={createdAt} member={member} />
      </NowMsProvider>
    );
    expect(screen.getByText('5').closest('time')).toHaveTextContent('5min');
    expect(screen.getByRole('img', { name: '17 visits' })).toHaveAttribute(
      'title',
      '17 visits'
    );
    expect(screen.queryByLabelText(/First seen/)).toBeNull();
    rerender(
      <AudienceLastCell
        lastSeenAt={createdAt}
        member={{
          ...member,
          referrerHistory: [
            { timestamp: createdAt, url: 'https://open.spotify.com' },
          ],
        }}
      />
    );
    expect(screen.getByLabelText(/First seen via spotify/)).toBeInTheDocument();
  });
});
