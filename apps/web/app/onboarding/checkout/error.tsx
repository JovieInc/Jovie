'use client';

import { SignupRecovery } from '@/components/features/onboarding/SignupRecovery';
import type { ErrorProps } from '@/types/common';

export default function PageError({ error }: ErrorProps) {
  return <SignupRecovery error={error} context='onboarding/checkout' />;
}
