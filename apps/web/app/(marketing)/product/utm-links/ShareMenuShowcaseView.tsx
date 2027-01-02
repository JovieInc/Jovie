'use client';

import {
  ChevronRight,
  Copy,
  Image as ImageIcon,
  Link2,
  type LucideIcon,
  MoreVertical,
  Share2,
  Video,
} from 'lucide-react';
import { SocialIcon } from '@/components/atoms/SocialIcon';
import { ReleaseArtworkImage } from '@/components/features/release/ReleaseArtworkImage';
import type {
  ShareMenuPreviewColumn,
  ShareMenuPreviewIcon,
} from './share-menu-preview';
import { SHARE_MENU_WRAPPER_CLASSES } from './static-menu-classes';
import './ShareMenuShowcase.css';

/** The Lucide icons `buildShareAction` uses, by display name. */
export const SHARE_MENU_LUCIDE_ICONS: Readonly<Record<string, LucideIcon>> = {
  [Copy.displayName ?? 'Copy']: Copy,
  [ImageIcon.displayName ?? 'Image']: ImageIcon,
  [Link2.displayName ?? 'Link2']: Link2,
  [Share2.displayName ?? 'Share2']: Share2,
  [Video.displayName ?? 'Video']: Video,
};

const CHEVRON = 'chevron';

function iconKey(icon: ShareMenuPreviewIcon): string {
  return icon.kind === 'social' ? `social-${icon.platform}` : icon.name;
}

function symbolId(key: string): string {
  return `share-menu-icon-${key}`;
}

function IconSymbol({ icon }: { readonly icon: ShareMenuPreviewIcon }) {
  const Icon =
    icon.kind === 'lucide'
      ? (SHARE_MENU_LUCIDE_ICONS[icon.name] ?? Link2)
      : undefined;
  return (
    <symbol id={symbolId(iconKey(icon))} viewBox='0 0 24 24'>
      {Icon ? <Icon /> : null}
      {icon.kind === 'social' ? (
        <SocialIcon platform={icon.platform} size={24} className='block' />
      ) : null}
    </symbol>
  );
}

function UseIcon({
  iconId,
  className,
}: {
  readonly iconId: string;
  readonly className?: string;
}) {
  return (
    <svg aria-hidden='true' className={className}>
      <use href={`#${symbolId(iconId)}`} />
    </svg>
  );
}

interface ShareMenuShowcaseViewProps {
  readonly release: {
    readonly title: string;
    readonly details: string;
    readonly coverSrc: string;
  };
  readonly columns: readonly ShareMenuPreviewColumn[];
  readonly compact?: boolean;
}

/**
 * Renders the open Share menu the server worked out, with no state and no
 * effects. Each icon is drawn once in a sprite and reused by every row that
 * shows it, which keeps the page HTML inside its budget.
 */
export function ShareMenuShowcaseView({
  release,
  columns,
  compact = false,
}: Readonly<ShareMenuShowcaseViewProps>) {
  const icons = new Map<string, ShareMenuPreviewIcon>();
  for (const row of columns.flatMap(column => column.rows)) {
    icons.set(iconKey(row.icon), row.icon);
  }

  return (
    <div data-testid='share-menu-showcase' className='share-menu-showcase'>
      <svg aria-hidden='true' className='share-menu-showcase__sprite'>
        {[...icons.values()].map(icon => (
          <IconSymbol key={iconKey(icon)} icon={icon} />
        ))}
        <symbol id={symbolId(CHEVRON)} viewBox='0 0 24 24'>
          <ChevronRight />
        </symbol>
      </svg>
      <div className='flex items-center gap-3'>
        <ReleaseArtworkImage
          src={release.coverSrc}
          alt=''
          size={40}
          className='size-10'
        />
        <span className='min-w-0 flex-1'>
          <span className='block truncate text-sm font-medium text-primary-token'>
            {release.title}
          </span>
          <span className='block truncate text-xs text-tertiary-token'>
            {release.details}
          </span>
        </span>
        <span
          aria-hidden='true'
          className='inline-flex h-7 w-7 items-center justify-center text-primary-token'
        >
          <MoreVertical className='h-4 w-4' />
        </span>
      </div>
      <div
        className={`share-menu-showcase__menus ${SHARE_MENU_WRAPPER_CLASSES} [&_li>span]:min-w-0 [&_li>span]:flex-1 [&_li>span]:truncate`}
      >
        {columns.map((column, index) => (
          <ul
            key={column.label}
            aria-label={column.label}
            className={compact && index > 0 ? 'max-md:hidden' : undefined}
            data-offset-rows={column.offsetRows}
          >
            {column.rows.map(row => (
              <li
                key={row.label}
                data-highlighted={row.highlighted ? '' : undefined}
              >
                <UseIcon iconId={iconKey(row.icon)} />
                <span>{row.label}</span>
                {row.hasChildren ? (
                  <UseIcon
                    iconId={CHEVRON}
                    className='share-menu-showcase__chevron'
                  />
                ) : null}
              </li>
            ))}
          </ul>
        ))}
      </div>
    </div>
  );
}
