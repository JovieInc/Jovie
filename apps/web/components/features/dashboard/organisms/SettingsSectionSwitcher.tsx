'use client';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@jovie/ui';
import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSettingsGroups } from '@/components/organisms/SettingsSidebarNav';

export function SettingsSectionSwitcher({ title }: { readonly title: string }) {
  const groups = useSettingsGroups();
  const pathname = usePathname();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className='max-w-full'>
        <span className='flex min-h-8 items-center gap-1'>
          <span className='truncate'>{title}</span>
          <ChevronDown aria-hidden='true' className='size-4 shrink-0' />
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='start' aria-label='Settings'>
        {groups.map(
          group =>
            group.items.length > 0 && (
              <div key={group.label}>
                <DropdownMenuLabel>{group.label}</DropdownMenuLabel>
                {group.items.map(item => (
                  <DropdownMenuItem key={item.id} asChild>
                    <Link
                      href={item.href}
                      aria-current={pathname === item.href ? 'page' : undefined}
                    >
                      {item.name}
                    </Link>
                  </DropdownMenuItem>
                ))}
              </div>
            )
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
