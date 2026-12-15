'use client';

import { type CSSProperties, type ReactNode, useMemo } from 'react';
import { cn } from '@/lib/utils';

type DrawerPropertyRowStyle = CSSProperties & {
  gridTemplateColumns: string;
};

export interface DrawerPropertyRowProps {
  readonly definitionList?: boolean;
  readonly label: ReactNode;
  readonly value: ReactNode;
  readonly labelWidth?: number;
  readonly size?: 'sm' | 'md';
  readonly align?: 'center' | 'start';
  readonly interactive?: boolean;
  readonly onClick?: () => void;
  readonly labelClassName?: string;
  readonly valueClassName?: string;
  readonly className?: string;
}

export function hasDrawerPropertyValue(value: ReactNode): boolean {
  if (typeof value === 'string') return value.trim().length > 0;
  return value != null && typeof value !== 'boolean';
}

export function DrawerPropertyRow({
  definitionList = false,
  label,
  value,
  labelWidth,
  size = 'md',
  align = 'center',
  interactive = false,
  onClick,
  labelClassName,
  valueClassName,
  className,
}: DrawerPropertyRowProps) {
  const Wrapper = interactive ? 'button' : 'div';
  const LabelElement = definitionList ? 'dt' : 'span';
  const Value = definitionList ? 'dd' : 'span';

  const sizeClasses = {
    sm: {
      container: 'min-h-6 gap-2 rounded-md px-0 py-px',
      label: 'text-2xs leading-[15px] tracking-normal',
      value: 'text-xs leading-4 tracking-normal',
    },
    md: {
      container: 'min-h-6 gap-2 rounded-md px-0 py-0.5',
      label: 'text-2xs leading-[15px] tracking-normal',
      value: 'text-xs leading-4 tracking-normal',
    },
  } as const;

  const styles = sizeClasses[size];

  const gridStyle = useMemo<DrawerPropertyRowStyle>(
    () => ({
      gridTemplateColumns:
        typeof labelWidth === 'number'
          ? `${labelWidth}px minmax(0, 1fr)`
          : 'var(--drawer-inspector-label-width, 92px) minmax(0, 1fr)',
    }),
    [labelWidth]
  );

  if (!hasDrawerPropertyValue(value)) return null;

  return (
    <Wrapper
      type={interactive ? 'button' : undefined}
      onClick={interactive ? onClick : undefined}
      className={cn(
        'grid w-full text-left transition-[background-color] duration-subtle',
        align === 'start' ? 'items-start' : 'items-center',
        styles.container,
        interactive &&
          'cursor-pointer hover:bg-surface-1/80 focus-visible:bg-surface-1/80 focus-visible:outline-none',
        className
      )}
      style={gridStyle}
    >
      <LabelElement
        className={cn(
          'font-[500] text-tertiary-token',
          styles.label,
          labelClassName
        )}
      >
        {label}
      </LabelElement>
      <Value
        className={cn(
          'min-w-0 font-[460] text-primary-token',
          styles.value,
          valueClassName
        )}
      >
        {value}
      </Value>
    </Wrapper>
  );
}
