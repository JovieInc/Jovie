'use client';

import { Button } from '@jovie/ui';
import { type QueryClient, QueryClientContext } from '@tanstack/react-query';
import { useContext, useMemo, useState } from 'react';
import { InspectorSection } from '@/components/molecules/inspector';
import type { WorkRef } from '@/lib/library/version-stacks';
import { useWorkVersionsQuery } from '@/lib/queries/useWorkVersionsQuery';
import { LibraryAddVersion } from './LibraryAddVersion';
import {
  FILE_VERSIONS_COLLAPSED_COUNT,
  type FileVersionRow,
  fileVersionRows,
} from './library-file-versions';

export interface LibraryFileVersionsProps {
  readonly workRef: WorkRef | null;
  readonly tabIndex?: number;
  readonly disabled?: boolean;
}

/**
 * Version history for a release or recording: one row per top-level
 * version, newest first, with its stems indented beneath, and an Add Version
 * row at the foot. A work with no stack yet shows only that row. Renders
 * nothing while loading, on error, or without a query client, so the Files
 * list above it never breaks.
 */
export function LibraryFileVersions({
  workRef,
  tabIndex,
  disabled,
}: LibraryFileVersionsProps) {
  const queryClient = useContext(QueryClientContext);
  if (!queryClient || !workRef) return null;
  return (
    <FileVersionsSection
      key={`${workRef.workType}:${workRef.workId}`}
      workRef={workRef}
      queryClient={queryClient}
      tabIndex={tabIndex}
      disabled={disabled}
    />
  );
}

function FileVersionsSection({
  workRef,
  queryClient,
  tabIndex,
  disabled,
}: {
  readonly workRef: WorkRef;
  readonly queryClient: QueryClient;
  readonly tabIndex?: number;
  readonly disabled?: boolean;
}) {
  const { data } = useWorkVersionsQuery(workRef, queryClient);
  const rows = useMemo(() => fileVersionRows(data), [data]);
  const [expanded, setExpanded] = useState(false);
  if (!data) return null;

  const collapsible = rows.length > FILE_VERSIONS_COLLAPSED_COUNT;
  const visible =
    collapsible && !expanded
      ? rows.slice(0, FILE_VERSIONS_COLLAPSED_COUNT)
      : rows;

  return (
    <InspectorSection
      title='Versions'
      className='mt-4'
      data-testid='library-file-versions'
    >
      {rows.length > 0 ? (
        <ul className='space-y-0.5'>
          {visible.map(row => (
            <VersionRow key={row.id} row={row} />
          ))}
        </ul>
      ) : null}
      {collapsible ? (
        <Button
          type='button'
          size='sm'
          variant='ghost'
          tabIndex={tabIndex}
          aria-expanded={expanded}
          onClick={() => setExpanded(value => !value)}
          data-testid='library-file-versions-toggle'
        >
          {expanded
            ? 'Show Fewer Versions'
            : `Show All ${rows.length} Versions`}
        </Button>
      ) : null}
      <LibraryAddVersion
        workRef={workRef}
        view={data}
        queryClient={queryClient}
        disabled={disabled}
        tabIndex={tabIndex}
      />
    </InspectorSection>
  );
}

function VersionRow({ row }: { readonly row: FileVersionRow }) {
  return (
    <li data-testid={`library-file-version-${row.id}`}>
      <div className='flex min-h-9 items-center gap-2 rounded-md px-2 text-xs'>
        <span className='shrink-0 font-medium tabular-nums text-primary-token'>
          {row.label}
        </span>
        <span className='min-w-0 flex-1 truncate text-tertiary-token'>
          {row.fileName}
        </span>
        {row.marker ? (
          <span
            className='shrink-0 text-2xs font-medium text-secondary-token'
            data-testid='library-file-version-marker'
          >
            {row.marker}
          </span>
        ) : null}
        {row.duration ? (
          <span className='shrink-0 text-2xs tabular-nums text-tertiary-token'>
            {row.duration}
          </span>
        ) : null}
      </div>
      {row.stems.length > 0 ? (
        <ul
          aria-label={`Stems for ${row.label}`}
          className='ml-4 space-y-0.5 border-l border-subtle pl-2'
        >
          {row.stems.map(stem => (
            <li
              key={stem.id}
              className='flex min-h-8 items-center gap-2 px-2 text-2xs'
              data-testid={`library-file-version-stem-${stem.id}`}
            >
              <span className='shrink-0 font-medium text-secondary-token'>
                {stem.label}
              </span>
              <span className='min-w-0 flex-1 truncate text-tertiary-token'>
                {stem.fileName}
              </span>
              {stem.duration ? (
                <span className='shrink-0 tabular-nums text-tertiary-token'>
                  {stem.duration}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
