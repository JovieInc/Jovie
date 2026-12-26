'use client';

import { type ReactNode, useState } from 'react';
import { BrandLogo } from '@/components/atoms/BrandLogo';
import styles from './ApprovalBar.module.css';

/** Animate the real composer out only when a decision takes its place. */
export function ApprovalMotion({
  active,
  children,
  composer,
}: {
  readonly active: boolean;
  readonly children?: ReactNode;
  readonly composer: ReactNode;
}) {
  const [previous, setPrevious] = useState(active);
  const [transition, setTransition] = useState(false);
  if (previous !== active) {
    setPrevious(active);
    setTransition(
      window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches ===
        true
    );
  }
  return (
    <div className={styles.slot}>
      {active ? children : null}
      {active && transition ? (
        <div
          aria-hidden
          inert
          className={styles.outgoing}
          onAnimationEnd={e => {
            if (e.target === e.currentTarget) setTransition(false);
          }}
        >
          {composer}
        </div>
      ) : null}
      {!active && (
        <div className={transition ? styles.opening : undefined}>
          {composer}
        </div>
      )}
      {!active && transition && (
        <div
          className={styles.fold}
          aria-hidden
          onAnimationEnd={e => {
            if (e.target === e.currentTarget) setTransition(false);
          }}
        >
          <BrandLogo size={28} tone='white' aria-hidden />
        </div>
      )}
    </div>
  );
}
