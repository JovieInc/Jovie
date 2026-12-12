'use client';

import {
  ProfilePill,
  profilePillCardFaceClassName,
  profilePillClassName,
} from '@jovie/ui/atoms/profile-pill';
import Link from 'next/link';
import type { MouseEvent, ReactNode } from 'react';

export type PrimaryPillTone = 'solid' | 'glass';
export type PrimaryPillShape = 'compact' | 'card';

export function PrimaryPill({
  children,
  onClick,
  href,
  external,
  type = 'button',
  disabled,
  ariaLabel,
  tone = 'solid',
  shape = 'compact',
}: Readonly<{
  children: ReactNode;
  onClick?: (event: MouseEvent<HTMLElement>) => void;
  href?: string;
  external?: boolean;
  type?: 'button' | 'submit';
  disabled?: boolean;
  ariaLabel?: string;
  tone?: PrimaryPillTone;
  shape?: PrimaryPillShape;
}>) {
  const routedContent =
    shape === 'card' ? (
      <span className={profilePillCardFaceClassName}>{children}</span>
    ) : (
      children
    );

  if (href && href.startsWith('/')) {
    return (
      <Link
        href={href}
        prefetch={false}
        className={profilePillClassName({ tone, shape })}
        data-profile-pill=''
        data-tone={tone}
        data-shape={shape}
        onClick={onClick}
        aria-label={ariaLabel}
      >
        {routedContent}
      </Link>
    );
  }

  if (href) {
    return (
      <a
        href={href}
        target={external ? '_blank' : undefined}
        rel={external ? 'noopener noreferrer' : undefined}
        className={profilePillClassName({ tone, shape })}
        data-profile-pill=''
        data-tone={tone}
        data-shape={shape}
        onClick={onClick}
        aria-label={ariaLabel}
      >
        {routedContent}
      </a>
    );
  }

  return (
    <ProfilePill
      type={type}
      tone={tone}
      shape={shape}
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
    >
      {children}
    </ProfilePill>
  );
}
