import { PageShell } from '@/components/canonical';
import styles from './layout.module.css';

export default function SettingsLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <PageShell
      maxWidth='full'
      frame='none'
      contentPadding='none'
      scroll='page'
      surfaceClassName={`pb-10 ${styles.surface}`}
      data-testid='settings-shell-content'
    >
      {children}
    </PageShell>
  );
}
