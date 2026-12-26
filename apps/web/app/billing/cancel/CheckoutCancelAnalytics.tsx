'use client';
import { useEffect } from 'react';
import { page, track } from '@/lib/analytics';

export default function CheckoutCancelAnalytics() {
  useEffect(() => {
    track('checkout_cancelled', {
      flow_type: 'checkout',
      page: 'cancel',
    });

    page('checkout_cancel', {
      page_type: 'billing',
      section: 'cancel',
      conversion: false,
    });
  }, []);

  return null;
}
