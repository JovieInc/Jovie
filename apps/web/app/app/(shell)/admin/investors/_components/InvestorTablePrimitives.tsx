import type { ReactNode } from 'react';
import { ContentSurfaceCard } from '@/components/molecules/ContentSurfaceCard';
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRoot,
  TableRow,
  UnifiedTableSkeleton,
} from '@/components/organisms/table';
import { presets, rowState } from '@/components/organisms/table/table.styles';
import type { ColumnDef } from '@/lib/tanstack-table';
import { cn } from '@/lib/utils';

export function InvestorTable({
  children,
  minWidth = 'min-w-investor-table',
}: Readonly<{
  children: ReactNode;
  minWidth?: string;
}>) {
  return (
    <div className='w-full min-w-0 overflow-x-auto'>
      <TableRoot
        rowMode='compact'
        className={cn('w-full border-collapse text-app', minWidth)}
      >
        {children}
      </TableRoot>
    </div>
  );
}

export function InvestorTableHead({
  children,
}: Readonly<{ children: ReactNode }>) {
  return <TableHead className='bg-surface-0'>{children}</TableHead>;
}

export function InvestorTableBody({
  children,
}: Readonly<{ children: ReactNode }>) {
  return <TableBody>{children}</TableBody>;
}

export function InvestorTableHeaderRow({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <TableHeaderRow className='border-b border-subtle text-left text-2xs font-caption text-secondary-token'>
      {children}
    </TableHeaderRow>
  );
}

export function InvestorTableHeaderCell({
  children,
  align = 'left',
  className,
}: Readonly<{
  children: ReactNode;
  align?: 'left' | 'right';
  className?: string;
}>) {
  return (
    <TableHeaderCell
      align={align}
      sticky={false}
      className={cn('px-3 py-1.5 font-medium', className)}
    >
      {children}
    </TableHeaderCell>
  );
}

export function InvestorTableRow({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <TableRow
      className={cn(
        presets.tableRow,
        'border-b border-subtle bg-transparent',
        rowState.hover
      )}
    >
      {children}
    </TableRow>
  );
}

export function InvestorTableCell({
  children,
  align = 'left',
  className,
  multiline = false,
}: Readonly<{
  children: ReactNode;
  align?: 'left' | 'right';
  className?: string;
  multiline?: boolean;
}>) {
  return (
    <TableCell
      align={align}
      multiline={multiline}
      className={cn('px-3 py-1 align-middle', className)}
    >
      {children}
    </TableCell>
  );
}

type InvestorPipelineSkeletonRow = {
  readonly label: string;
  readonly investor: string;
  readonly stage: string;
  readonly score: string;
  readonly views: string;
  readonly lastViewed: string;
  readonly status: string;
};

const INVESTOR_TABLE_MIN_WIDTH = '760px';

const INVESTOR_TABLE_SKELETON_COLUMNS = [
  {
    id: 'label',
    header: 'Label',
    size: 200,
    minSize: 180,
  },
  {
    id: 'investor',
    header: 'Investor',
    size: 150,
    minSize: 140,
  },
  {
    id: 'stage',
    header: 'Stage',
    size: 100,
    minSize: 96,
  },
  {
    id: 'score',
    header: 'Score',
    size: 64,
    minSize: 56,
  },
  {
    id: 'views',
    header: 'Views',
    size: 64,
    minSize: 56,
  },
  {
    id: 'lastViewed',
    header: 'Last Viewed',
    size: 110,
    minSize: 96,
  },
  {
    id: 'status',
    header: 'Status',
    size: 72,
    minSize: 64,
  },
] satisfies ColumnDef<InvestorPipelineSkeletonRow, unknown>[];

const INVESTOR_TABLE_SKELETON_COLUMN_CONFIG = [
  { variant: 'release' as const, width: '100%' },
  { variant: 'person' as const, width: '100%' },
  { variant: 'badge' as const, width: '72px' },
  { variant: 'text' as const, width: '40px' },
  { variant: 'text' as const, width: '40px' },
  { variant: 'meta' as const, width: '100%' },
  { variant: 'badge' as const, width: '72px' },
];

export function InvestorTableSkeleton() {
  return (
    <ContentSurfaceCard className='overflow-hidden' surface='table'>
      <UnifiedTableSkeleton<InvestorPipelineSkeletonRow>
        columns={INVESTOR_TABLE_SKELETON_COLUMNS}
        skeletonRows={5}
        skeletonColumnConfig={INVESTOR_TABLE_SKELETON_COLUMN_CONFIG}
        rowMode='compact'
        minWidth={INVESTOR_TABLE_MIN_WIDTH}
      />
    </ContentSurfaceCard>
  );
}
