'use client';

import Link from 'next/link';
import { createContext, useContext } from 'react';
import { APP_ROUTES } from '@/constants/routes';

export const ReceiptContext = createContext<string | null>(null);

export function PaidReceipt() {
  const text = useContext(ReceiptContext);
  return text ? (
    <p
      className='mt-3 flex items-center justify-between gap-3 text-start text-[13px] text-secondary-token'
      data-testid='checkout-success-status'
    >
      {text}
      <Link
        className='inline-flex min-h-11 items-center underline'
        href={APP_ROUTES.BILLING}
      >
        Billing
      </Link>
    </p>
  ) : null;
}
