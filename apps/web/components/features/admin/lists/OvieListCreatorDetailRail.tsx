'use client';

import { Button } from '@jovie/ui';
import Link from 'next/link';
import {
  DrawerCardActionBar,
  EntityHeader,
} from '@/components/molecules/drawer';
import { PersonCell } from '@/components/organisms/table/atoms/PersonCell';
import { APP_ROUTES } from '@/constants/routes';
import { AdminDetailRail } from '@/features/admin/layout/AdminDetailRail';
import type { ListMember } from '@/lib/ovie/lists/model';
import type { ListCreator } from '@/lib/ovie/lists/types';
import { creatorDisplayName, creatorFacts } from './CreatorSourcingRow';
import { StarRating } from './StarRating';

export function OvieListCreatorDetailRail({
  creator,
  member,
  busy,
  onClose,
  onRate,
  onFavorite,
  onRemove,
}: {
  readonly creator: ListCreator | undefined;
  readonly member: ListMember | null;
  readonly busy?: boolean;
  readonly onClose: () => void;
  readonly onRate: (rating: number | null) => void;
  readonly onFavorite: (favorite: boolean) => void;
  readonly onRemove?: () => void;
}) {
  const name = creatorDisplayName(creator);
  const open = member !== null;
  return (
    <AdminDetailRail
      isOpen={open}
      onClose={onClose}
      ariaLabel={`${name} list details`}
    >
      <EntityHeader
        title={name}
        actions={
          <DrawerCardActionBar
            primaryActions={[]}
            onClose={onClose}
            overflowTriggerPlacement='card-top-right'
            overflowTriggerIcon='vertical'
            className='border-0 bg-transparent px-0 py-0'
          />
        }
      />
      <div className='flex flex-col gap-4 px-4 py-3'>
        <PersonCell
          name={name}
          secondary={creatorFacts(creator)}
          avatarUrl={creator?.avatarUrl ?? null}
          verified={Boolean(creator?.isVerified)}
        />
        {creator ? (
          <p className='text-xs text-secondary-token'>
            <Link
              href={`${APP_ROUTES.ADMIN_CREATORS}?q=${encodeURIComponent(creator.username)}`}
              className='text-primary-token underline-offset-2 hover:underline'
            >
              Open creator profile
            </Link>
          </p>
        ) : null}
        {member && member.state === 'member' ? (
          <div className='flex flex-col gap-3'>
            <StarRating
              value={member.rating}
              onChange={onRate}
              label={`Rating for ${name}`}
              disabled={busy}
            />
            <Button
              size='sm'
              variant='secondary'
              disabled={busy}
              onClick={() => onFavorite(!member.favorite)}
            >
              {member.favorite ? 'Unfavorite' : 'Favorite'}
            </Button>
            {onRemove ? (
              <Button
                size='sm'
                variant='ghost'
                disabled={busy}
                onClick={onRemove}
              >
                Remove From List
              </Button>
            ) : null}
          </div>
        ) : null}
        {member?.suggestionReasons?.length ? (
          <div>
            <h3 className='text-balance text-xs font-medium text-secondary-token'>
              Why Suggested
            </h3>
            <ul className='mt-1 list-disc space-y-1 pl-4 text-xs text-tertiary-token'>
              {member.suggestionReasons.map(reason => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </AdminDetailRail>
  );
}
