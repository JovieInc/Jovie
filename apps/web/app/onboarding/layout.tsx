import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { ProfileWebVitalsReporter as WebVitalsReporter } from '@/components/features/profile/ProfileWebVitalsReporter';
import '../../styles/system-b-app.css';

export const dynamic = 'force-dynamic';

// Legacy onboarding URLs redirect to /start; checkout remains under this route
// group and handles its own auth gating.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function OnboardingLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <>
      <WebVitalsReporter />
      {children}
    </>
  );
}
