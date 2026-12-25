import { Button } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { TableContextMenu } from '@/components/organisms/table';
import { redactUnsharedContact } from '@/lib/audience/share-gate';
import type { AudienceMember } from '@/types';
import { buildAudienceActions } from './audience-actions';
import { copyTextToClipboard, downloadVCard } from './utils';

const member: AudienceMember = {
  id: 'audience-actions-member',
  type: 'email',
  displayName: 'Sasha Fan',
  locationLabel: 'Los Angeles, US',
  geoCity: 'Los Angeles',
  geoCountry: 'US',
  visits: 12,
  engagementScore: 72,
  intentLevel: 'high',
  latestActions: [],
  referrerHistory: [],
  utmParams: {},
  email: 'sasha@example.com',
  emailVisibleToArtist: true,
  phoneVisibleToArtist: true,
  phone: '+14155550123',
  spotifyConnected: false,
  purchaseCount: 0,
  tipAmountTotalCents: 0,
  tipCount: 0,
  tags: [],
  deviceType: 'mobile',
  lastSeenAt: null,
};

function AudienceActions({
  member,
  canBlock,
}: {
  readonly member: AudienceMember;
  readonly canBlock: boolean;
}) {
  const [showDetails, setShowDetails] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [status, setStatus] = useState('');
  const visibleContact = redactUnsharedContact(member);

  async function copyContact(
    contact: AudienceMember,
    field: 'email' | 'phone'
  ) {
    const value = redactUnsharedContact(contact)[field];
    if (!value) {
      setStatus('This contact detail has not been shared.');
      return;
    }
    try {
      const copied = await copyTextToClipboard(value);
      setStatus(copied ? 'Contact detail copied' : 'Could not copy contact');
    } catch {
      setStatus('Could not copy contact');
    }
  }

  const items = buildAudienceActions(member, {
    canBlock,
    onViewDetails: () => setShowDetails(true),
    onCopyEmail: contact => void copyContact(contact, 'email'),
    onCopyPhone: contact => void copyContact(contact, 'phone'),
    onExportVCard: contact => {
      downloadVCard(redactUnsharedContact(contact));
      setStatus('Contact exported as vCard');
    },
    onBlock: contact => {
      setRemoved(true);
      setShowDetails(false);
      setStatus(`${contact.displayName ?? 'Audience member'} removed`);
    },
  });

  return (
    <div className='w-80 max-w-full space-y-3'>
      <p className='text-xs text-secondary-token'>
        Right-click the member to view actions.
      </p>
      {removed ? null : (
        <TableContextMenu items={items}>
          <div
            className='border-y border-subtle px-3 py-2'
            data-testid='audience-actions-member'
          >
            <p className='text-sm text-primary-token'>{member.displayName}</p>
            <p className='text-xs text-secondary-token'>
              {member.locationLabel}
            </p>
          </div>
        </TableContextMenu>
      )}
      {showDetails ? (
        <section aria-label='Member Details' className='space-y-2'>
          <dl className='grid grid-cols-2 gap-2 text-sm'>
            <dt className='text-secondary-token'>Email</dt>
            <dd className='text-primary-token'>
              {visibleContact.email ?? 'Not shared'}
            </dd>
            <dt className='text-secondary-token'>Phone</dt>
            <dd className='text-primary-token'>
              {visibleContact.phone ?? 'Not shared'}
            </dd>
          </dl>
          <Button
            variant='ghost'
            size='sm'
            onClick={() => setShowDetails(false)}
          >
            Close Details
          </Button>
        </section>
      ) : null}
      <p role='status' className='text-xs text-secondary-token'>
        {status}
      </p>
    </div>
  );
}

const meta = {
  title: 'Dashboard/Audience/AudienceActions',
  component: AudienceActions,
  parameters: { layout: 'centered' },
  args: { member, canBlock: true },
  argTypes: {
    canBlock: { control: 'boolean', name: 'Can Remove Member' },
    member: { control: 'object' },
  },
} satisfies Meta<typeof AudienceActions>;

export default meta;
type Story = StoryObj<typeof meta>;

async function openActions(canvasElement: HTMLElement) {
  await userEvent.pointer({
    keys: '[MouseRight]',
    target: within(canvasElement).getByTestId('audience-actions-member'),
  });
  return within(canvasElement.ownerDocument.body);
}

export const ContactActions: Story = {
  play: async ({ canvasElement }) => {
    const body = await openActions(canvasElement);
    await expect(
      await body.findByRole('menuitem', { name: 'Copy Email' })
    ).not.toHaveAttribute('aria-disabled', 'true');
    await expect(
      body.getByRole('menuitem', { name: 'Remove Member' })
    ).toBeVisible();
    await expect(
      body.queryByRole('menuitem', { name: /Send Notification|Block/ })
    ).toBeNull();
  },
};

export const WithoutRemoval: Story = {
  args: { canBlock: false },
  play: async ({ canvasElement }) => {
    const body = await openActions(canvasElement);
    await expect(
      await body.findByRole('menuitem', { name: 'Export As vCard' })
    ).toBeVisible();
    await expect(
      body.queryByRole('menuitem', { name: 'Remove Member' })
    ).toBeNull();
  },
};

export const UnsharedContact: Story = {
  args: {
    member: {
      ...member,
      emailVisibleToArtist: false,
      phoneVisibleToArtist: false,
    },
  },
  play: async ({ canvasElement }) => {
    const body = await openActions(canvasElement);
    await expect(
      await body.findByRole('menuitem', { name: 'Copy Email' })
    ).toHaveAttribute('aria-disabled', 'true');
    await expect(
      body.getByRole('menuitem', { name: 'Copy Phone' })
    ).toHaveAttribute('aria-disabled', 'true');
  },
};

export const ViewDetails: Story = {
  play: async ({ canvasElement }) => {
    const body = await openActions(canvasElement);
    await userEvent.click(
      await body.findByRole('menuitem', { name: 'View Details' })
    );
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('region', { name: 'Member Details' })
    ).toHaveTextContent('sasha@example.com');
    await userEvent.click(
      canvas.getByRole('button', { name: 'Close Details' })
    );
    await expect(
      canvas.queryByRole('region', { name: 'Member Details' })
    ).toBeNull();
  },
};

export const RemoveMember: Story = {
  play: async ({ canvasElement }) => {
    const body = await openActions(canvasElement);
    await userEvent.click(
      await body.findByRole('menuitem', { name: 'Remove Member' })
    );
    const canvas = within(canvasElement);
    await expect(canvas.queryByTestId('audience-actions-member')).toBeNull();
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Sasha Fan removed'
    );
  },
};
