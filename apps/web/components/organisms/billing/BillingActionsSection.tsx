'use client';

import { Button, ConfirmDialog } from '@jovie/ui';
import { CreditCard, XCircle } from 'lucide-react';
import { motion } from 'motion/react';
import { BillingPortalLink } from '@/components/molecules/BillingPortalLink';
import { ContentSectionHeader } from '@/components/molecules/ContentSectionHeader';
import { ContentSurfaceCard } from '@/components/molecules/ContentSurfaceCard';
import { track } from '@/lib/analytics';
import { getLimit } from '@/lib/entitlements/registry';
import { LINEAR_EASE } from './billing-constants';

const FREE_ANALYTICS_DAYS = getLimit('free', 'analyticsRetentionDays');
const FREE_CONTACTS_LIMIT = getLimit('free', 'contactsLimit');

export function BillingActionsSection({
  cancelDialogOpen,
  setCancelDialogOpen,
  handleCancelSubscription,
  cancelMutationPending,
}: {
  readonly cancelDialogOpen: boolean;
  readonly setCancelDialogOpen: (open: boolean) => void;
  readonly handleCancelSubscription: () => void;
  readonly cancelMutationPending: boolean;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.15, ease: LINEAR_EASE }}
    >
      <ContentSurfaceCard className='overflow-hidden p-0'>
        <ContentSectionHeader
          title='Manage Subscription'
          subtitle='Billing portal access and cancellation controls.'
          className='px-4 py-3'
        />
        <div className='flex flex-col gap-3 px-4 py-4 sm:flex-row'>
          <BillingPortalLink variant='secondary' size='sm'>
            <CreditCard className='mr-2 h-4 w-4' />
            Payment &amp; Invoices
          </BillingPortalLink>

          <Button
            variant='ghost'
            size='sm'
            className='justify-start text-error hover:bg-error-subtle hover:text-error'
            onClick={() => {
              track('subscription_cancel_clicked', {
                source: 'billing_dashboard',
              });
              setCancelDialogOpen(true);
            }}
          >
            <XCircle className='mr-2 h-4 w-4' />
            Cancel Subscription
          </Button>

          <ConfirmDialog
            open={cancelDialogOpen}
            onOpenChange={setCancelDialogOpen}
            title='Cancel your subscription?'
            body={
              <div className='space-y-3'>
                <p>
                  You keep paid access until the end of your current billing
                  period. Then your account moves to Free.
                </p>
                <p className='text-pretty'>
                  Your public artist profile and existing Smart Links stay live.
                  You keep your saved contacts, even if you have more than the
                  Free plan limit.
                </p>
                <ul className='space-y-2'>
                  <li className='flex items-start gap-2'>
                    <XCircle
                      className='mt-0.5 h-4 w-4 shrink-0 text-error'
                      aria-hidden='true'
                    />
                    <span>
                      <strong>Analytics</strong> shows the last{' '}
                      {FREE_ANALYTICS_DAYS} days on Free. Advanced analytics and
                      filtering out your own visits require a paid plan.
                    </span>
                  </li>
                  <li className='flex items-start gap-2'>
                    <XCircle
                      className='mt-0.5 h-4 w-4 shrink-0 text-error'
                      aria-hidden='true'
                    />
                    <span>
                      <strong>Contact export</strong> requires a paid plan.
                    </span>
                  </li>
                  <li className='flex items-start gap-2'>
                    <XCircle
                      className='mt-0.5 h-4 w-4 shrink-0 text-error'
                      aria-hidden='true'
                    />
                    <span>
                      <strong>New saved contacts</strong> can be added when you
                      have fewer than {FREE_CONTACTS_LIMIT} saved contacts.
                    </span>
                  </li>
                </ul>
                <p className='text-secondary-token'>
                  You can resubscribe anytime.
                </p>
              </div>
            }
            cancelLabel='Keep Subscription'
            confirmLabel='Cancel Subscription'
            variant='destructive'
            onConfirm={handleCancelSubscription}
            isLoading={cancelMutationPending}
          />
        </div>
      </ContentSurfaceCard>
    </motion.div>
  );
}
