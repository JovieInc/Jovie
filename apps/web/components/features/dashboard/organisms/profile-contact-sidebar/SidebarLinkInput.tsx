'use client';

/* eslint-disable react-hooks/refs -- refs.setReference and refs.setFloating from useFloating are callback refs, not ref value accesses */

import {
  autoUpdate,
  FloatingPortal,
  flip,
  offset,
  shift,
  size,
  useFloating,
} from '@floating-ui/react';
import { Input, PlainButton } from '@jovie/ui';
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  getPlatformIconMetadata,
  SocialIcon,
} from '@/components/atoms/SocialIcon';
import { LINEAR_SURFACE } from '@/components/tokens/linear-surface';
import type { LinkSection } from '@/features/dashboard/organisms/links/utils/link-display-utils';
import { cn } from '@/lib/utils';
import { getContrastTextOnBrand } from '@/lib/utils/color';
import {
  type DetectedLink,
  detectLinkForReview,
} from '@/lib/utils/platform-detection';
import { useUniversalLinkInput } from '../../molecules/universal-link-input/useUniversalLinkInput';
import {
  looksLikeUrlOrDomain,
  type RankedPlatformOption,
} from '../../molecules/universal-link-input/utils';
import { WebsiteBatch } from './WebsiteBatch';

interface SidebarLinkInputProps {
  readonly categoryFilter: LinkSection;
  readonly existingPlatforms: string[];
  readonly onAdd: (link: DetectedLink) => void;
  readonly onSaveLink?: (link: DetectedLink) => Promise<void>;
  readonly onCancel: () => void;
  readonly creatorName?: string;
}

function SidebarSuggestionItem({
  option,
  active,
  onMouseEnter,
  onClick,
}: {
  readonly option: RankedPlatformOption;
  readonly active: boolean;
  readonly onMouseEnter: () => void;
  readonly onClick: () => void;
}) {
  const iconMeta = getPlatformIconMetadata(option.icon);
  const iconHex = iconMeta?.hex ? `#${iconMeta.hex}` : null;

  return (
    <PlainButton
      className={cn(
        'flex w-full min-h-11 items-center gap-2.5 px-3 py-2.5 text-left text-app text-primary-token transition-[background-color,color] duration-subtle ease-subtle active:bg-surface-2',
        active ? 'bg-surface-2' : 'hover:bg-surface-2'
      )}
      onMouseEnter={onMouseEnter}
      onClick={onClick}
    >
      <span
        className={cn(
          'flex h-6 w-6 shrink-0 items-center justify-center rounded-md',
          !iconHex && 'bg-surface-2 text-secondary-token'
        )}
        style={
          iconHex
            ? {
                backgroundColor: iconHex,
                color: getContrastTextOnBrand(iconHex),
              }
            : undefined
        }
      >
        <SocialIcon platform={option.icon} className='h-3.5 w-3.5' />
      </span>
      <span className='font-caption'>{option.name}</span>
      <span className='text-xs text-tertiary-token'>{option.hint}</span>
      {active && (
        <span className='ml-auto max-sm:hidden text-xs text-tertiary-token sm:inline'>
          Enter
        </span>
      )}
    </PlainButton>
  );
}

export function SidebarLinkInput({
  categoryFilter,
  existingPlatforms,
  onAdd,
  onSaveLink,
  onCancel,
  creatorName,
}: SidebarLinkInputProps) {
  const [batch, setBatch] = useState('');
  const reviewing = useRef(false);
  function review(text: string) {
    reviewing.current = true;
    setBatch(text.slice(0, 24_576));
  }
  const {
    url,
    activeSuggestionIndex,
    urlInputRef,
    detectedLink,
    platformSuggestions,
    shouldShowAutosuggest,
    handleUrlChange,
    handleKeyDown: hookKeyDown,
    handleAdd,
    setAutosuggestOpen,
    setActiveSuggestionIndex,
    commitPlatformSelection,
  } = useUniversalLinkInput({
    detect: onSaveLink ? detectLinkForReview : undefined,
    onAdd: link => {
      if (onSaveLink && link.platform.id === 'website')
        review(link.originalUrl);
      else onAdd(link);
    },
    existingPlatforms,
    creatorName,
    categoryFilter,
    chatEnabled: false,
    clearSignal: 0,
  });

  // Focus the field when the row opens (the parent mounts this on demand).
  useEffect(() => {
    urlInputRef.current?.focus();
  }, [urlInputRef]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Escape' && !shouldShowAutosuggest) {
        e.preventDefault();
        onCancel();
        return;
      }
      hookKeyDown(e);
    },
    [hookKeyDown, onCancel, shouldShowAutosuggest]
  );

  const { refs, floatingStyles } = useFloating({
    open: shouldShowAutosuggest,
    placement: 'bottom-start',
    middleware: [
      offset(4),
      flip(),
      shift({ padding: 8 }),
      size({
        apply({ rects, elements }) {
          Object.assign(elements.floating.style, {
            minWidth: `${rects.reference.width}px`,
          });
        },
      }),
    ],
    whileElementsMounted: autoUpdate,
  });

  if (batch && onSaveLink) {
    return <WebsiteBatch text={batch} onSave={onSaveLink} onClose={onCancel} />;
  }
  return (
    <div
      ref={refs.setReference}
      className={cn('relative', LINEAR_SURFACE.drawerCard, 'p-2')}
    >
      <Input
        ref={urlInputRef}
        type='url'
        placeholder='Type name or paste link...'
        value={url}
        onChange={e => handleUrlChange(e.target.value)}
        onPaste={event => {
          if (!onSaveLink) return;
          const text = event.clipboardData.getData('text/plain').trim();
          if (
            !text ||
            (text.length <= 2048 &&
              !text.includes('\n') &&
              detectLinkForReview(text).platform.id !== 'website')
          )
            return;
          event.preventDefault();
          review(text);
        }}
        onKeyDown={handleKeyDown}
        onFocus={() => {
          const trimmed = url.trim();
          if (
            trimmed.length > 0 &&
            !looksLikeUrlOrDomain(trimmed) &&
            !detectedLink?.isValid
          ) {
            setAutosuggestOpen(true);
          }
        }}
        onBlur={() => {
          setTimeout(() => {
            setAutosuggestOpen(false);
            setActiveSuggestionIndex(0);
          }, 150);
          setTimeout(() => {
            if (!reviewing.current && !urlInputRef.current?.value.trim()) {
              onCancel();
            }
          }, 200);
        }}
        inputMode='url'
        autoCapitalize='none'
        autoCorrect='off'
        autoComplete='off'
        aria-label='Add Link'
      />

      {shouldShowAutosuggest && (
        <FloatingPortal>
          <div
            ref={refs.setFloating}
            style={floatingStyles}
            className='z-100 max-h-60 overflow-y-auto overflow-x-hidden overscroll-contain rounded-lg border border-subtle bg-(--app-shell-content-surface) py-1 shadow-popover'
            onMouseDown={e => e.preventDefault()}
            aria-hidden='true'
          >
            {platformSuggestions.map((option, index) => (
              <SidebarSuggestionItem
                key={option.id}
                option={option}
                active={index === activeSuggestionIndex}
                onMouseEnter={() => setActiveSuggestionIndex(index)}
                onClick={() => commitPlatformSelection(option)}
              />
            ))}
          </div>
        </FloatingPortal>
      )}

      {detectedLink?.isValid && (
        <PlainButton
          onClick={handleAdd}
          className='mt-2 flex w-full items-center gap-2 rounded-md border border-subtle bg-surface-0 px-3 py-2 text-app transition-colors hover:bg-surface-1'
        >
          <SocialIcon
            platform={detectedLink.platform.icon}
            className='h-4 w-4'
          />
          <span className='min-w-0 flex-1 truncate'>
            {detectedLink.normalizedUrl}
          </span>
          <span className='ml-auto shrink-0 text-app font-caption text-accent'>
            Add
          </span>
        </PlainButton>
      )}
    </div>
  );
}
