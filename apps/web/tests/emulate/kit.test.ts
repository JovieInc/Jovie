// @vitest-environment node
import { once } from 'node:events';
import { createServer } from 'node:http';
import { text } from 'node:stream/consumers';
import { Resend } from 'resend';
import Stripe from 'stripe';
import { afterEach, expect, it, vi } from 'vitest';
import { stripeTransport } from '@/lib/emulate/origins.server';
import { startEmulators } from './kit';
import { priceId } from './stripe/billing';

afterEach(() => vi.unstubAllEnvs());
it('completes hosted checkout, delivers signed replays and maintains billing state', async () => {
  let api: Stripe;
  const events: Stripe.Event[] = [];
  const receiver = createServer(async (req, res) => {
    try {
      if (req.url !== '/api/stripe/webhooks')
        throw new Error('Unexpected route');
      events.push(
        api.webhooks.constructEvent(
          await text(req),
          String(req.headers['stripe-signature']),
          kit.env.STRIPE_WEBHOOK_SECRET
        )
      );
      res.end('ok');
    } catch {
      res.writeHead(400).end();
    }
  });
  receiver.listen(0, '127.0.0.1');
  await once(receiver, 'listening');
  const address = receiver.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing listener');
  const appUrl = 'http://127.0.0.1:' + address.port;
  const kit = await startEmulators({
    services: ['stripe', 'resend', 'google', 'apple', 'slack', 'ai'],
    appUrl,
    stripe: { duplicate: true, outOfOrder: true },
  });
  try {
    for (const [key, value] of Object.entries(kit.env)) vi.stubEnv(key, value);
    const apiKey = kit.env.STRIPE_SECRET_KEY;
    api = new Stripe(apiKey, stripeTransport(apiKey));
    const session = await api.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: priceId, quantity: 1 }],
      customer_email: 'artist@example.test',
      subscription_data: { metadata: { clerk_user_id: 'artist' } },
      success_url: appUrl + '/?id={CHECKOUT_SESSION_ID}',
      cancel_url: appUrl,
    });
    const hosted = String(session.url);
    expect(await (await fetch(hosted)).text()).toContain('Pay');
    const completed = await fetch(hosted + '/complete', {
      method: 'POST',
      redirect: 'manual',
    });
    expect(completed.status, await completed.text()).toBe(302);
    expect(completed.headers.get('location')).toContain(session.id);
    expect(events.map(e => e.type)).toEqual(
      [
        'invoice.payment_succeeded',
        'customer.subscription.created',
        'checkout.session.completed',
      ].flatMap(type => [type, type])
    );
    expect(new Set(events.map(e => e.id)).size).toBe(3);
    const paid = await api.checkout.sessions.retrieve(session.id);
    expect(paid.payment_status).toBe('paid');
    const customer = String(paid.customer);
    expect(
      await api.customers.search({ query: "email:'artist@example.test'" })
    ).toMatchObject({ data: [{ id: customer }] });
    const sub = await api.subscriptions.retrieve(String(paid.subscription));
    expect(sub.metadata.clerk_user_id).toBe('artist');
    const invoice = await api.invoices.retrieve(String(sub.latest_invoice));
    expect(invoice.status).toBe('paid');
    expect((await api.invoices.createPreview({ customer })).amount_due).toBe(
      invoice.amount_paid
    );
    const payment = (await api.invoicePayments.list({ invoice: invoice.id }))
      .data[0];
    const payment_intent = String(payment.payment.payment_intent);
    const refund = await api.refunds.create(
      { payment_intent },
      { idempotencyKey: 'refund-once' }
    );
    expect((await api.refunds.retrieve(refund.id)).amount).toBe(
      invoice.amount_paid
    );
    expect(
      (
        await api.refunds.create(
          { payment_intent },
          { idempotencyKey: 'refund-once' }
        )
      ).id
    ).toBe(refund.id);
    expect((await api.charges.retrieve(String(refund.charge))).refunded).toBe(
      true
    );
    const schedule = await api.subscriptionSchedules.create({
      from_subscription: sub.id,
    });
    expect(
      (await api.subscriptionSchedules.retrieve(schedule.id)).phases
    ).toHaveLength(1);
    await api.subscriptionSchedules.release(schedule.id);
    expect(
      (await api.subscriptions.update(sub.id, { cancel_at_period_end: true }))
        .cancel_at_period_end
    ).toBe(true);
    expect((await api.subscriptions.cancel(sub.id)).status).toBe('canceled');
    const account = await api.accounts.create({ type: 'express' });
    expect((await api.accounts.retrieve(account.id)).charges_enabled).toBe(
      false
    );
    expect(
      (await api.setupIntents.create({ customer })).client_secret
    ).toBeTruthy();
    expect(
      (await api.billingPortal.sessions.create({ customer })).url
    ).toContain(kit.url('stripe'));
    const mail = new Resend(kit.env.RESEND_API_KEY);
    const sent = await mail.emails.send({
      from: 'team@example.test',
      to: 'artist@example.test',
      subject: 'Code',
      text: '123456',
    });
    expect(sent.error).toBeNull();
    expect((await mail.emails.get(String(sent.data?.id))).data?.text).toBe(
      '123456'
    );
    await kit.reset();
    expect((await api.subscriptions.list()).data).toEqual([]);
    expect(
      (await api.customers.list({ email: 'artist@example.test' })).data
    ).toEqual([]);
    expect((await api.prices.retrieve(priceId)).active).toBe(true);
  } finally {
    receiver.close();
    receiver.closeAllConnections();
    await kit.close();
  }
});
