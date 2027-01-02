'use client';

import { Button } from '@jovie/ui';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { BrandLogo } from '@/components/atoms/BrandLogo';
import styles from './ApprovalBar.module.css';

export function ApprovalMotion({
  active,
  children,
  composer,
}: {
  readonly active: boolean;
  readonly children?: ReactNode;
  readonly composer: ReactNode;
}) {
  const position = 'absolute top-1/2 -mt-5 grid size-10 place-items-center';
  const root = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [compact, setCompact] = useState(false);
  const [previous, setPrevious] = useState(active);
  const [changing, setChanging] = useState(false);
  if (previous !== active) {
    setPrevious(active);
    setChanging(true);
    setCompact(false);
  }
  useEffect(() => {
    if (active) return;
    let last = 0;
    function scroll(event: Event) {
      const node = root.current;
      const scroller = event.target;
      if (
        !node ||
        (scroller instanceof Element && !scroller.parentElement?.contains(node))
      )
        return;
      const top =
        scroller instanceof Element ? scroller.scrollTop : window.scrollY;
      if (top !== last) {
        if (top < last && node.dataset.compact === 'true') setChanging(true);
        setCompact(
          top > 24 &&
            top > last &&
            !node.matches(':focus-within') &&
            !node.querySelector('textarea')?.value &&
            !node.querySelector('[aria-expanded=true]')
        );
      }
      last = top;
    }
    document.addEventListener('scroll', scroll, true);
    return () => document.removeEventListener('scroll', scroll, true);
  }, [active]);
  const small = !active && compact;
  return (
    <div
      ref={root}
      className={`relative w-full ${styles.slot}`}
      data-compact={small}
      data-changing={changing}
      onFocusCapture={event => {
        // Pressing the opener focuses it before the click lands. Expanding on
        // that focus would remove the button and lose the click with it.
        if (!opener.current?.contains(event.target)) setCompact(false);
      }}
    >
      {active ? (
        children
      ) : (
        <div inert={small} className={styles.composer}>
          {composer}
        </div>
      )}
      {active && changing && (
        <div
          inert
          aria-hidden
          className={`absolute inset-0 pointer-events-none ${styles.outgoing}`}
        >
          {composer}
        </div>
      )}
      {(small || changing) && (
        <div
          className={`${position} pointer-events-none ${styles.fold}`}
          onAnimationEnd={e => {
            if (e.target === e.currentTarget && e.elapsedTime !== 0.05)
              setChanging(false);
          }}
        >
          <BrandLogo size={24} tone='white' aria-hidden />
        </div>
      )}
      {small && (
        <Button
          ref={opener}
          variant='ghost'
          type='button'
          aria-label='Open Ask Jovie'
          className={`${position} ${styles.expand}`}
          onClick={() => {
            setCompact(false);
            setChanging(true);
            requestAnimationFrame(() =>
              root.current
                ?.querySelector<HTMLElement>('textarea, input')
                ?.focus()
            );
          }}
        />
      )}
    </div>
  );
}
