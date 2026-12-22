'use client';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@jovie/ui';
import { useRouter } from 'next/navigation';
import {
  CONTACT_LIFECYCLE_STAGES,
  getContactLifecycleStageLabel,
} from '@/lib/contacts/lifecycle';
import type { AdminContactStageMetrics } from './AdminContactsTable';

export interface ContactTagOption {
  readonly tag: string;
  readonly count: number;
}

interface ContactsTableFiltersProps {
  readonly stage: string | null;
  readonly tag: string | null;
  readonly tagOptions: readonly ContactTagOption[];
  readonly metrics: AdminContactStageMetrics;
  readonly buildHref: (params: Record<string, string | null>) => string;
}

/** Stage and tag filters for admin People contacts; a tag lists everyone carrying it. */
export function ContactsTableFilters({
  stage,
  tag,
  tagOptions,
  metrics,
  buildHref,
}: ContactsTableFiltersProps) {
  const router = useRouter();
  return (
    <div className='flex shrink-0 items-center gap-2'>
      <div className='w-56'>
        <Select
          value={stage ?? 'all'}
          onValueChange={value =>
            router.push(
              buildHref({ stage: value === 'all' ? null : value, page: null })
            )
          }
        >
          <SelectTrigger aria-label='Filter By Lifecycle Stage'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value='all'>All stages ({metrics.total})</SelectItem>
            {CONTACT_LIFECYCLE_STAGES.map(value => (
              <SelectItem key={value} value={value}>
                {getContactLifecycleStageLabel(value)} ({metrics[value]})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className='w-48'>
        <Select
          value={tag ?? 'all'}
          onValueChange={value =>
            router.push(
              buildHref({
                tag: value === 'all' ? null : value,
                stage: null,
                page: null,
              })
            )
          }
        >
          <SelectTrigger aria-label='Filter By Tag'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value='all'>All customers</SelectItem>
            {tagOptions.map(option => (
              <SelectItem key={option.tag} value={option.tag}>
                {option.tag} ({option.count})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
