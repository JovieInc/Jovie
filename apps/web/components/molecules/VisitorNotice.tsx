import Link from 'next/link';
import type { VisitorBlocker } from '@/lib/profile/visitor-link';

export function VisitorNotice({
  blocker,
}: {
  readonly blocker: VisitorBlocker;
}) {
  return (
    <Link
      href={blocker.href}
      prefetch={false}
      className='text-xs text-secondary-token underline'
    >
      {blocker.message}
    </Link>
  );
}
