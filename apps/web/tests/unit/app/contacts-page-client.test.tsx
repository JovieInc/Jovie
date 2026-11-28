import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { contactsManagerMock, useContactsQueryMock } = vi.hoisted(() => ({
  contactsManagerMock: vi.fn(),
  useContactsQueryMock: vi.fn(),
}));

vi.mock('@/features/dashboard/organisms/ContactsManager', () => ({
  ContactsManager: (props: { readonly isLoading: boolean }) => {
    contactsManagerMock(props);
    return (
      <div
        data-loading={String(props.isLoading)}
        data-testid='contacts-table'
      />
    );
  },
}));

vi.mock('@/lib/queries', () => ({
  useContactsQuery: useContactsQueryMock,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/app/contacts',
  useSearchParams: () => new URLSearchParams(),
}));

import { ContactsPageClient } from '@/app/app/(shell)/contacts/ContactsPageClient';

const baseProps = {
  profileId: 'profile_123',
  artistName: 'Tim White',
  artistHandle: 'tim-white',
};

describe('ContactsPageClient', () => {
  beforeEach(() => {
    contactsManagerMock.mockReset();
    useContactsQueryMock.mockReset();
  });

  it('renders the stable contacts workspace while its query is pending', async () => {
    useContactsQueryMock.mockReturnValue({
      data: undefined,
      isError: false,
      isLoading: true,
    });

    render(<ContactsPageClient {...baseProps} />);

    expect(await screen.findByTestId('contacts-table')).toHaveAttribute(
      'data-loading',
      'true'
    );
    expect(useContactsQueryMock).toHaveBeenCalledWith('profile_123');
    expect(contactsManagerMock).toHaveBeenCalledWith({
      ...baseProps,
      initialContacts: [],
      isLoading: true,
    });
  });

  it('hydrates the workspace with client-owned query data', async () => {
    const contacts = [{ id: 'contact_1', role: 'bookings' }];
    useContactsQueryMock.mockReturnValue({
      data: contacts,
      isError: false,
      isLoading: false,
    });

    render(<ContactsPageClient {...baseProps} />);

    await waitFor(() =>
      expect(contactsManagerMock).toHaveBeenCalledWith({
        ...baseProps,
        initialContacts: contacts,
        isLoading: false,
      })
    );
  });

  it('keeps a stable ready surface when contact loading fails', () => {
    useContactsQueryMock.mockReturnValue({
      data: undefined,
      isError: true,
      isLoading: false,
    });

    render(<ContactsPageClient {...baseProps} />);

    expect(screen.getByTestId('contacts-table')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Contacts' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByTestId('contacts-toolbar-count')).toHaveTextContent(
      '0 contacts'
    );
    expect(
      screen.getByText('Failed to load contacts. Please refresh the page.')
    ).toBeInTheDocument();
    expect(contactsManagerMock).not.toHaveBeenCalled();
  });

  it('keeps cached contacts visible when a background refetch fails', async () => {
    const contacts = [{ id: 'contact_1', role: 'bookings' }];
    useContactsQueryMock.mockReturnValue({
      data: contacts,
      isError: true,
      isLoading: false,
    });

    render(<ContactsPageClient {...baseProps} />);

    await waitFor(() =>
      expect(contactsManagerMock).toHaveBeenCalledWith({
        ...baseProps,
        initialContacts: contacts,
        isLoading: false,
      })
    );
    expect(
      screen.queryByText('Failed to load contacts. Please refresh the page.')
    ).not.toBeInTheDocument();
  });

  it('keeps the contacts table out of the shell hydration task', () => {
    // A static import puts the table's first commit back in the shell's one
    // blocking hydration task: the 214-220 ms frozen frame the production
    // crawl flagged on /app/contacts.
    const source = readFileSync(
      join(process.cwd(), 'app/app/(shell)/contacts/ContactsPageClient.tsx'),
      'utf8'
    );
    expect(source).not.toMatch(
      /^import[^;]*from '@\/features\/dashboard\/organisms\/ContactsManager'/m
    );
    expect(source).toMatch(
      /dynamic\(\s*\(\) =>\s*import\('@\/features\/dashboard\/organisms\/ContactsManager'\)/
    );
  });
});
