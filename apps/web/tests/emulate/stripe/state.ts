import type Stripe from 'stripe';
import {
  type Dispatch,
  list,
  metadata,
  paidSubscription,
  price,
  priceId,
} from './billing';
import { ResourceError, Resources, requireRecord } from './resources';

type Paid = ReturnType<typeof paidSubscription>;
export type Subscription = Omit<Partial<Stripe.Subscription>, 'items'> &
  Pick<Paid['subscription'], 'items'>;
export class Billing {
  readonly draft = new Map<string, URLSearchParams>();
  readonly sessions = new Map<string, Partial<Stripe.Checkout.Session>>();
  readonly subscriptions = new Map<string, Subscription>();
  readonly invoices = new Map<string, Paid['invoice']>();
  readonly payments = new Map<string, Partial<Stripe.InvoicePayment>>();
  readonly charges = new Map<string, Partial<Stripe.Charge>>();
  readonly intents = new Map<string, Partial<Stripe.PaymentIntent>>();
  readonly prices = new Map<string, Partial<Stripe.Price>>([[priceId, price]]);
  readonly resources: Resources;
  constructor(
    private dispatch: Dispatch,
    private api: Stripe,
    private reverse: boolean
  ) {
    this.resources = new Resources(dispatch);
  }
  async complete(key: string) {
    const params = this.draft.get(key);
    if (!params) return;
    this.draft.delete(key);
    const original = requireRecord(this.sessions.get(key));
    const selected = requireRecord(
      this.prices.get(params.get('line_items[0][price]') ?? '')
    );
    const customer =
      params.get('customer') ??
      (
        await this.api.customers.create({
          email: params.get('customer_email') ?? undefined,
        })
      ).id;
    const { subscription, invoice, payment, intent, charge } = paidSubscription(
      customer,
      params,
      selected as Stripe.Price
    );
    const session = {
      ...original,
      customer,
      subscription: subscription.id,
      invoice: invoice.id,
      status: 'complete',
      payment_status: 'paid',
      amount_total: invoice.amount_paid,
      currency: invoice.currency,
      url: null,
    } satisfies Partial<Stripe.Checkout.Session>;
    this.sessions.set(key, session);
    this.subscriptions.set(subscription.id, subscription);
    this.invoices.set(invoice.id, invoice);
    this.payments.set(payment.id, payment);
    this.intents.set(intent.id, intent);
    this.charges.set(charge.id, charge);
    const events: [Stripe.Event.Type, object][] = [
      ['checkout.session.completed', session],
      ['customer.subscription.created', subscription],
      ['invoice.payment_succeeded', invoice],
    ];
    for (const [type, data] of this.reverse ? events.reverse() : events)
      await this.dispatch(type, data);
  }
  private async subscription(key: string, method: string, p: URLSearchParams) {
    const sub = requireRecord(this.subscriptions.get(key));
    if (method === 'GET') return sub;
    if (method === 'DELETE') {
      sub.status = 'canceled';
      sub.cancel_at_period_end = false;
    } else {
      if (p.has('cancel_at_period_end'))
        sub.cancel_at_period_end = p.get('cancel_at_period_end') === 'true';
      const next = p.get('items[0][price]');
      if (next)
        requireRecord(sub.items?.data[0]).price = requireRecord(
          this.prices.get(next)
        ) as Stripe.Price;
      sub.metadata = { ...sub.metadata, ...metadata(p) };
    }
    await this.dispatch(
      method === 'DELETE'
        ? 'customer.subscription.deleted'
        : 'customer.subscription.updated',
      sub
    );
    return sub;
  }
  private preview(p: URLSearchParams) {
    const sub = requireRecord(
      p.has('subscription')
        ? this.subscriptions.get(p.get('subscription') ?? '')
        : [...this.subscriptions.values()].find(
            s => s.customer === p.get('customer') && s.status === 'active'
          )
    );
    const next = p.get('subscription_details[items][0][price]');
    const target = next
      ? requireRecord(this.prices.get(next))
      : sub.items?.data[0]?.price;
    const amount = Number(target?.unit_amount);
    return {
      object: 'invoice',
      customer: sub.customer,
      currency: target?.currency,
      amount_due: amount,
      amount_paid: 0,
      total: amount,
      status: 'draft',
      lines: list([{ description: 'Subscription', amount, quantity: 1 }], ''),
    };
  }
  async route(
    method: string,
    path: string,
    p: URLSearchParams,
    origin: string
  ) {
    const [, , resource, key = '', action = ''] = path.split('/');
    const matches = (field: string, value: unknown) =>
      !p.has(field) || p.get(field) === value;
    switch (resource) {
      case 'subscriptions':
        if (key) return this.subscription(key, method, p);
        return list(
          [...this.subscriptions.values()]
            .reverse()
            .filter(
              s =>
                matches('customer', s.customer) &&
                (p.get('status') === 'all' ||
                  (p.has('status')
                    ? matches('status', s.status)
                    : s.status !== 'canceled'))
            ),
          path,
          p
        );
      case 'invoices':
        if (key === 'create_preview') return this.preview(p);
        if (key) return requireRecord(this.invoices.get(key));
        return list(
          [...this.invoices.values()]
            .reverse()
            .filter(
              i =>
                matches('customer', i.customer) &&
                matches('status', i.status) &&
                matches(
                  'subscription',
                  i.parent?.subscription_details?.subscription
                )
            ),
          path,
          p
        );
      case 'invoice_payments':
        return list(
          [...this.payments.values()].filter(
            entry =>
              matches('invoice', entry.invoice) &&
              matches('status', entry.status) &&
              matches('payment[payment_intent]', entry.payment?.payment_intent)
          ),
          path,
          p
        );
      case 'charges':
        return this.charges.get(key);
      case 'payment_intents':
        return this.intents.get(key);
      case 'prices':
        return this.prices.get(key);
      case 'subscription_schedules':
        return this.resources.schedule(key, action, p, this.subscriptions);
      case 'refunds':
        return this.resources.refund(key, p, this.charges);
      case 'accounts':
      case 'setup_intents':
      case 'account_links':
      case 'billing_portal':
        return this.resources.other(resource, key, p, origin);
      case 'customers': {
        if (key !== 'search') return;
        const query = p.get('query') ?? '';
        const match = /^(email|metadata\['clerk_user_id'\]):'(.*)'$/.exec(
          query
        );
        if (!match) throw new ResourceError('Unsupported customer search');
        const customers = await this.api.customers.list({ limit: 100 });
        const data = customers.data.filter(
          c =>
            (match[1] === 'email' ? c.email : c.metadata.clerk_user_id) ===
            match[2]
        );
        return { ...list(data, path, p), object: 'search_result' };
      }
      case 'checkout': {
        if (key !== 'sessions' || method !== 'GET') return;
        if (!action)
          return list(
            [...this.sessions.values()].filter(
              s =>
                matches('customer', s.customer) &&
                matches('subscription', s.subscription)
            ),
            path,
            p
          );
        const session = this.sessions.get(action);
        if (!session) return;
        const expanded = p.getAll('expand[]');
        return {
          ...session,
          subscription:
            expanded.includes('subscription') &&
            typeof session.subscription === 'string'
              ? this.subscriptions.get(session.subscription)
              : session.subscription,
        };
      }
    }
  }
}
