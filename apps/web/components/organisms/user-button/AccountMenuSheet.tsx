import {
  type CommonDropdownItem,
  PlainButton,
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from '@jovie/ui';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './account-menu.module.css';
import { ACCOUNT_MENU_LABELS } from './account-menu-row';

function SheetRows({
  items,
  close,
}: {
  items: CommonDropdownItem[];
  close: () => void;
}) {
  return items.map(item => {
    if (item.type === 'custom') return <div key={item.id}>{item.render()}</div>;
    if (item.type !== 'action' && item.type !== 'submenu') return null;
    // Account actions use Lucide icons exclusively.
    const Icon = item.icon as LucideIcon | undefined;
    const label = (
      <>
        {Icon && <Icon aria-hidden />}
        <span className='flex-1 truncate text-start'>{item.label}</span>
      </>
    );
    if (item.type === 'submenu')
      return (
        <details key={item.id} className={styles.disclosure}>
          <summary className={item.className}>
            {label}
            <ChevronDown aria-hidden className='size-4' />
          </summary>
          <div className='ps-4'>
            <SheetRows items={item.items} close={close} />
          </div>
        </details>
      );
    return (
      <PlainButton
        type='button'
        key={item.id}
        aria-label={item.label}
        className={item.className}
        disabled={item.disabled}
        onClick={() => {
          if (item.closeOnSelect !== false) close();
          item.onClick();
        }}
      >
        {item.content ?? label}
      </PlainButton>
    );
  });
}

export function AccountMenuSheet({
  trigger,
  items,
  open,
  onOpenChange,
}: {
  trigger: ReactNode;
  items: CommonDropdownItem[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent
        side='bottom'
        hideClose
        aria-describedby={undefined}
        className={`${styles.surface} ${styles.sheet}`}
      >
        <SheetTitle className='sr-only'>Account</SheetTitle>
        <PlainButton
          type='button'
          aria-label={ACCOUNT_MENU_LABELS.close}
          className='mx-auto flex h-5 w-16 justify-center'
          onClick={() => onOpenChange(false)}
        >
          <span className='h-1 w-9 rounded-full bg-current opacity-30' />
        </PlainButton>
        <SheetRows items={items} close={() => onOpenChange(false)} />
      </SheetContent>
    </Sheet>
  );
}
