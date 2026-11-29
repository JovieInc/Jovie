import { sql as drizzleSql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { createInsertSchema, createSelectSchema } from 'drizzle-zod';
import { ACCOUNT_CLASSES } from '@/lib/accounts/account-class';
import { themeModeEnum, userStatusLifecycleEnum } from './enums';

// Users table
export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Nullable as of the server identity-flip commit of the Clerk → Better
    // Auth cutover (migration 0073; see docs/auth/better-auth-migration-plan.md).
    // Retained one release afterwards as a rollback breadcrumb — rows created
    // post-cutover carry `betterAuthUserId` and leave `clerkId` null.
    clerkId: text('clerk_id').unique(),
    // Link to the Better Auth identity row (ba_users.id). Nullable: Clerk-era
    // rows are adopted by verified email on first Better Auth sign-in.
    betterAuthUserId: text('better_auth_user_id').unique(),
    name: text('name'),
    email: text('email').unique(),

    // Single source of truth for user lifecycle
    userStatus: userStatusLifecycleEnum('user_status').notNull(),

    // Historical waitlist entry reference (used by auth gate logic)
    waitlistEntryId: uuid('waitlist_entry_id'),

    isAdmin: boolean('is_admin').default(false).notNull(),
    // End of a time-boxed admin grant on a test fixture (B13). NULL for every
    // real admin. Admin authority reads `effectiveIsAdmin` (lib/admin), which
    // treats an ended grant as not admin even before the cleanup job runs.
    adminExpiresAt: timestamp('admin_expires_at'),
    isPro: boolean('is_pro').default(false),
    plan: text('plan').default('free'), // 'free' | 'trial' | 'pro' | 'max'
    stripeCustomerId: text('stripe_customer_id').unique(),
    stripeSubscriptionId: text('stripe_subscription_id').unique(),
    stripePriceId: text('stripe_price_id'),
    billingUpdatedAt: timestamp('billing_updated_at'),
    billingVersion: integer('billing_version').default(1).notNull(),
    lastBillingEventAt: timestamp('last_billing_event_at'),
    // Lifecycle email tracking
    founderWelcomeSentAt: timestamp('founder_welcome_sent_at'),
    welcomeFailedAt: timestamp('welcome_failed_at'),
    outboundSuppressedAt: timestamp('outbound_suppressed_at'),
    suppressionFailedAt: timestamp('suppression_failed_at'),
    // Max plan beta access request
    growthAccessRequestedAt: timestamp('growth_access_requested_at'),
    growthAccessReason: text('growth_access_reason'),
    // Reverse trial tracking
    trialStartedAt: timestamp('trial_started_at'),
    trialEndsAt: timestamp('trial_ends_at'),
    trialConvertedAt: timestamp('trial_converted_at'),
    trialNotificationsSent: integer('trial_notifications_sent').default(0),
    // Active creator profile (FK added post-create to avoid circular dependency)
    activeProfileId: uuid('active_profile_id'),
    // Internal-account classification (founder dogfood, E2E, canary, agent).
    // NULL = external customer. Written at creation from the email tags or the
    // x-jovie-account-class header; every company metric reads it through
    // lib/accounts/internal-account.ts together with the email rules.
    accountClass: text('account_class', { enum: ACCOUNT_CLASSES }),
    // Referral tracking
    referredByCode: text('referred_by_code'), // The referral code used at signup
    deletedAt: timestamp('deleted_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  table => ({
    userStatusIdx: index('idx_users_user_status').on(table.userStatus),
    activeProfileIdx: index('idx_users_active_profile_id')
      .on(table.activeProfileId)
      .where(drizzleSql`active_profile_id IS NOT NULL`),
  })
);

// Per-user settings (separate from creator profile)
export const userSettings = pgTable('user_settings', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  themeMode: themeModeEnum('theme_mode').notNull().default('system'),
  sidebarCollapsed: boolean('sidebar_collapsed').notNull().default(false),
  oviePrivacyLockEnabled: boolean('ovie_privacy_lock_enabled')
    .notNull()
    .default(false),
  oviePrivacyLockVersion: integer('ovie_privacy_lock_version')
    .notNull()
    .default(0),
  oviePrivacyLockedAt: timestamp('ovie_privacy_locked_at'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Schema validations
export const insertUserSchema = createInsertSchema(users);
export const selectUserSchema = createSelectSchema(users);

// Types
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

export type UserSettings = typeof userSettings.$inferSelect;
export type NewUserSettings = typeof userSettings.$inferInsert;
