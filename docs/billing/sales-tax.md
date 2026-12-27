# Subscription sales tax

The server treats missing or unknown `STRIPE_SALES_TAX` values as `off`.
Use the [CDTFA retailer guide](https://cdtfa.ca.gov/industry/retailers-and-purchasers-of-digital-products/retailers.htm) and confirm classification and effective dates with a tax adviser. Check each renewal separately.

## Launch decision

Keep collection off until Tim has filed for the seller’s permit and explicitly approves launch. Launch with `STRIPE_SALES_TAX=added` and exclusive prices. The monthly list price and each artist’s locked price are pre-tax. In the Los Angeles sandbox example, $20.00 plus $2.05 tax totals $22.05. Use Stripe’s actual total for the paid screen, receipts and Billing. The alternate `included` mode is for inclusive prices only.

## Enable in order

1. Obtain the seller’s permit and confirm collection authority.
2. Verify the Stripe Tax head office and register the applicable jurisdictions in Stripe with the correct effective dates.
3. Verify the product tax code for each subscription product, including retired offers.
4. Check every price including locks. Use exclusive for `added` or inclusive for `included`. An unspecified price needs a matching Stripe Tax default. In the default billing portal enable address edits and invoice history, and disable plan updates so changes go through app validation.
5. After approval, set the server value to `added` and redeploy. Checkout requires a billing address and saves it on the Stripe customer. A wallet can supply it. Card street and ZIP checks do not decide tax location.
6. From apps/web run `pnpm exec node --conditions=react-server --import tsx scripts/migrate-sales-tax.ts`. Review the dry run privately. Resolve missing billing addresses via the portal and handle schedules, unknown owners and multiple items separately. Repeat with `--apply --confirm` to enable future renewals. Live keys also require `--allow-live`, even for inspection.
7. Check one authorized purchase against the expected rate. Inspect the hosted invoice and PDF for billing address, discount, tax line and total. Match the total to Billing history and verify revenue excludes tax. Monitor webhook failures including invoice finalization and disabled automatic tax.

## Switch off

Remove the value or set it to `off` and redeploy. Expire open sessions from the previous mode. Stripe keeps automatic tax on existing subscriptions and schedules. Review and disable it separately there if authorized. Recheck the next invoice.

## Sandbox proof and limits

Run Golden Path manually with `sales_tax_proof`. It verifies the test key and pinned account, fills an absent test head office with a synthetic California location via Tax Settings, then creates a missing active California state sales tax registration via Tax Registrations. These test settings persist. It refuses active New York or Texas registrations. It creates a business SaaS test product, disposable test prices, a one-use promotion and test-clock buyers, then deletes each clock. The output contains only scenario names and cents.

The failed-ZIP card checks AVS independently of a real wallet. Verify wallet presentation on a supported device. The test creates a Stripe credit note linked to the existing refund and verifies the credited net, tax and total against the invoice. [Stripe Billing](https://docs.stripe.com/tax/subscriptions#handle-refunds) automatically reduces tax liability on refund. The app issues no additional credit. The app stores no new address fields. Existing raw webhook records for replay can contain Stripe billing details. Tips, filing, remittance, back taxes and automatic correction of prior invoices are outside this change.
