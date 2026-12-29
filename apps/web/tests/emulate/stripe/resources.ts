import type Stripe from 'stripe';
import { type Dispatch, id, metadata, now } from './billing';
import type { Subscription } from './state';

export class ResourceError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message);
  }
}

export function requireRecord<T>(value: T | undefined | null): T {
  if (!value) throw new ResourceError('No such resource', 404);
  return value;
}
function phase(params: URLSearchParams, index: number) {
  const key = 'phases[' + index + ']';
  const get = (field: string) => params.get(key + '[' + field + ']');
  return {
    start_date: Number(get('start_date')),
    end_date: Number(get('end_date')),
    items: [{ price: params.get(key + '[items][0][price]'), quantity: 1 }],
  };
}
export class Resources {
  private schedules = new Map<
    string,
    Partial<Stripe.SubscriptionSchedule> & { subscription: string | null }
  >();
  private refunds = new Map<string, Partial<Stripe.Refund>>();
  private accounts = new Map<string, Partial<Stripe.Account>>();
  private setups = new Map<string, Partial<Stripe.SetupIntent>>();
  constructor(private dispatch: Dispatch) {}
  schedule(
    key: string,
    action: string,
    params: URLSearchParams,
    subscriptions: Map<string, Subscription>
  ) {
    if (!key) {
      const from = params.get('from_subscription') ?? '';
      const sub = requireRecord(subscriptions.get(from));
      if (sub.schedule) throw new ResourceError('Already scheduled');
      const item = requireRecord(sub.items?.data[0]);
      const current = {
        start_date: item.current_period_start,
        end_date: item.current_period_end,
      };
      const schedule = {
        id: id('sub_sched'),
        object: 'subscription_schedule',
        subscription: from,
        status: 'active',
        customer: sub.customer,
        current_phase: current,
        metadata: {},
      } satisfies Partial<Stripe.SubscriptionSchedule>;
      const result = {
        ...schedule,
        phases: [
          {
            ...current,
            items: [{ price: item.price.id, quantity: item.quantity }],
          },
        ],
      };
      sub.schedule = schedule.id;
      this.schedules.set(schedule.id, schedule);
      Object.assign(schedule, result);
      return result;
    }
    const schedule = requireRecord(this.schedules.get(key));
    if (action === 'release') {
      const sub = requireRecord(subscriptions.get(schedule.subscription ?? ''));
      sub.schedule = null;
      schedule.released_subscription = schedule.subscription;
      schedule.subscription = null;
      schedule.status = 'released';
    } else if (params.has('phases[0][start_date]')) {
      Object.assign(schedule, {
        phases: [phase(params, 0), phase(params, 1)],
        metadata: metadata(params),
        end_behavior: params.get('end_behavior'),
      });
    }
    return schedule;
  }
  async refund(
    key: string,
    params: URLSearchParams,
    charges: Map<string, Partial<Stripe.Charge>>
  ) {
    if (key) return requireRecord(this.refunds.get(key));
    const charge = requireRecord(
      params.has('charge')
        ? charges.get(params.get('charge') ?? '')
        : [...charges.values()].find(
            c => c.payment_intent === params.get('payment_intent')
          )
    );
    const remaining = Number(charge.amount) - Number(charge.amount_refunded);
    const amount = Number(params.get('amount') ?? remaining);
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > remaining)
      throw new ResourceError('Invalid refund amount');
    const refund = {
      id: id('re'),
      object: 'refund',
      amount,
      charge: charge.id,
      payment_intent: charge.payment_intent,
      created: now(),
      currency: charge.currency,
      status: 'succeeded',
      metadata: metadata(params),
    } satisfies Partial<Stripe.Refund>;
    this.refunds.set(refund.id, refund);
    charge.refunded = amount === remaining;
    charge.amount_refunded = Number(charge.amount_refunded) + amount;
    await this.dispatch('charge.refunded', charge);
    return refund;
  }
  other(
    resource: string,
    key: string,
    params: URLSearchParams,
    origin: string
  ) {
    if (resource === 'accounts') {
      if (key) return requireRecord(this.accounts.get(key));
      const account = {
        id: id('acct'),
        object: 'account',
        email: params.get('email'),
        country: params.get('country') ?? 'US',
        charges_enabled: false,
        payouts_enabled: false,
        details_submitted: false,
        metadata: metadata(params),
        capabilities: {},
        requirements: {
          alternatives: [],
          current_deadline: null,
          errors: [],
          eventually_due: [],
          past_due: [],
          pending_verification: [],
          currently_due: [],
          disabled_reason: null,
        },
      } satisfies Partial<Stripe.Account>;
      this.accounts.set(account.id, account);
      return account;
    }
    if (resource === 'account_links') {
      requireRecord(this.accounts.get(params.get('account') ?? ''));
      return {
        object: 'account_link',
        url: origin + '/connect/' + params.get('account'),
        created: now(),
        expires_at: now() + 300,
      } satisfies Stripe.AccountLink;
    }
    if (resource === 'setup_intents') {
      if (key) return requireRecord(this.setups.get(key));
      const setup = {
        id: id('seti'),
        object: 'setup_intent',
        customer: params.get('customer'),
        client_secret: id('emulate'),
        status: 'requires_payment_method',
        metadata: metadata(params),
        created: now(),
        livemode: false,
      } satisfies Partial<Stripe.SetupIntent>;
      this.setups.set(setup.id, setup);
      return setup;
    }
    const session = id('bps');
    return {
      id: session,
      object: 'billing_portal.session',
      customer: params.get('customer') ?? '',
      url: origin + '/portal/' + session,
      return_url: params.get('return_url'),
      created: now(),
      livemode: false,
    } satisfies Partial<Stripe.BillingPortal.Session>;
  }
}
