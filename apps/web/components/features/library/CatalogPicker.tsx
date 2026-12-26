'use client';

import { CommonDropdown } from '@jovie/ui';
import type { Ref } from 'react';

export function CatalogPicker({
  id,
  label,
  value,
  placeholder,
  options,
  onValueChange,
  disabled,
  triggerRef,
}: Readonly<{
  id?: string;
  label: string;
  value: string;
  placeholder: string;
  options: readonly { value: string; label: string }[];
  onValueChange: (value: string) => void;
  disabled?: boolean;
  triggerRef?: Ref<HTMLButtonElement>;
}>) {
  const selected = options.find(option => option.value === value)?.label;
  return (
    <CommonDropdown
      defaultTriggerType='select'
      selectTriggerId={id}
      selectTriggerRef={triggerRef}
      selectTriggerLabel={selected ?? placeholder}
      aria-label={selected ? `${label}, ${selected}` : label}
      triggerClassName='min-w-0'
      disabled={disabled}
      align='start'
      items={[
        {
          type: 'radio',
          id: 'choices',
          value,
          onValueChange,
          items: options.map(option => ({ ...option, id: option.value })),
        },
      ]}
    />
  );
}
