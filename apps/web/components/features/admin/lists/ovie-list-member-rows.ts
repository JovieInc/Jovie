import { createMultiFieldFilterFn } from '@/components/organisms/table';
import type { ListMember } from '@/lib/ovie/lists/model';
import type { ListCreator } from '@/lib/ovie/lists/types';
import { creatorDisplayName, creatorFacts } from './CreatorSourcingRow';

export interface OvieListMemberRow {
  readonly rowKey: string;
  readonly listId: string;
  readonly listName?: string;
  readonly member: ListMember;
  readonly creator: ListCreator | undefined;
}

export function buildOvieListMemberRows(input: {
  readonly listId: string;
  readonly listName?: string;
  readonly members: readonly ListMember[];
  readonly creatorsById: ReadonlyMap<string, ListCreator>;
  readonly rowKey?: (listId: string, member: ListMember) => string;
}): OvieListMemberRow[] {
  const { listId, listName } = input;
  const keyFor =
    input.rowKey ??
    ((rowListId, member) =>
      input.listName ? `${rowListId}:${member.creatorId}` : member.creatorId);
  return input.members.map(member => ({
    rowKey: keyFor(listId, member),
    listId,
    listName,
    member,
    creator: input.creatorsById.get(member.creatorId),
  }));
}

export const ovieListMemberFilterFn =
  createMultiFieldFilterFn<OvieListMemberRow>([
    row => creatorDisplayName(row.creator),
    row => row.creator?.username ?? '',
    row => creatorFacts(row.creator),
    row => (row.member.suggestionReasons ?? []).join(' '),
    row => row.listName ?? '',
  ]);
