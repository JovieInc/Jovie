import type { ReactNode } from 'react';
import styles from './HomeCatalogOverview.module.css';

/** One bottom slot in the Home panel, including while the column loads. */
export function HomeDock({ children }: { readonly children: ReactNode }) {
  return (
    <div
      className={`${styles.dock} sticky bottom-4 mt-auto pt-10 before:mask-t-from-0%`}
    >
      {children}
    </div>
  );
}
