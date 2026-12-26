'use client';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@jovie/ui';

/** A fixed set of strings, with optional display names for stored enum values. */
export function FixedChoiceField<T extends string>({
  id,
  label,
  value,
  options,
  onValueChange,
  labels,
}: Readonly<{
  id?: string;
  label: string;
  value: T;
  options: readonly T[];
  onValueChange: (value: T) => void;
  labels?: Readonly<Partial<Record<T, string>>>;
}>) {
  return (
    <Select
      value={value}
      onValueChange={next => {
        const choice = options.find(option => option === next);
        if (choice !== undefined) onValueChange(choice);
      }}
    >
      <SelectTrigger id={id} aria-label={label} className='w-auto'>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map(option => (
          <SelectItem key={option} value={option}>
            {labels?.[option] ?? option}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
