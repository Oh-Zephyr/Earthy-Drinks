# Earthy Drinks

Storefront, fruit-mix preorder, checkout and owner dashboard. HTML, CSS and vanilla JavaScript on a small Node server, with Postgres. There is no build step.

Client questions, launch checklist and what has and has not been tested: [`docs/HANDOVER.md`](docs/HANDOVER.md).

## Try it on your computer

Needs Node 20 or newer (tested on Node 22).

```bash
npm install
npm run demo
```

Open `http://localhost:3000` and `http://localhost:3000/admin`. The terminal prints the dashboard sign-in. The demo uses **sample prices and pretend payments**, keeps data in memory and resets when stopped. Never show demo prices to customers as real ones.

| Command | What it does |
|---|---|
| `npm run demo` | Sample data, pretend payments |
| `npm run dev` | The real launch state, with a local database in `.data/` |
| `npm test` | Automated tests (in-memory database) |
| `npm run create-admin` | Create or reset an owner account |

On first start without sample data, no drink has a price, so nothing can be bought. Customers see "Price to be confirmed" and a WhatsApp button until the owner adds sizes and prices.

For `npm run dev`, copy `.env.example` to `.env` and set `ADMIN_EMAIL` and `ADMIN_PASSWORD` (12+ characters). Set `PAYMENT_SANDBOX=1` to try the payment flow locally.

To run the tests against a real Postgres server, set `TEST_DATABASE_URL`. **This wipes that database's `public` schema.** Only point it at a throwaway database.

## Going live

These steps have not been run against live accounts yet.

### 1. Database (Supabase or any Postgres)

Create a project and copy the **Transaction pooler** connection string. Tables are created on the first request. Row-level security is switched on with no public policies; the site connects as the table owner, from the server only.

Set `DATABASE_CA_CERT` to the provider's CA certificate. Without it the connection is encrypted but the server's certificate is **not verified**.

Turn on backups before taking real orders.

### 2. Hosting (Vercel)

A business site needs the **Pro** plan: Vercel limits the free Hobby plan to [non-commercial use](https://vercel.com/docs/limits/fair-use-guidelines).

Import the repository (no framework preset, no build command) and add these environment variables:

| Variable | Value |
|---|---|
| `SITE_URL` | The public address, e.g. `https://your-domain.com` |
| `DATABASE_URL` | Pooler connection string |
| `DATABASE_CA_CERT` | CA certificate (PEM) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | First owner account. Remove the password after the first sign-in |
| `PAYSTACK_SECRET_KEY` | Start with `sk_test_…` |
| `PAYSTACK_WEBHOOK_SECRET` | Only if the Paystack dashboard shows a webhook signing secret |
| `RESEND_API_KEY`, `NOTIFY_FROM` | Email sending, from a verified domain |
| `CRON_SECRET` | A long random string |
| `NODEJS_HELPERS` | `0` (keeps the webhook body untouched) |

`vercel.json` also schedules a daily job that rechecks pending payments, retries failed emails and clears expired sessions.

Do not set `PAYMENT_SANDBOX` in production; it is ignored there.

### 3. Payments (Paystack)

1. In Paystack, set the webhook URL to `https://your-domain.com/api/webhooks/paystack`.
2. With the **test** key, place an order that succeeds, one that fails and one you abandon. Check that the order page and dashboard match what Paystack shows, and that the webhook reports success.
3. Switch to the live key. Make one small real payment and refund it.

An order is marked paid only after the server asks Paystack and the amount, currency (NGN) and reference all match. There is deliberately no "mark as paid" button. Refunds are made in Paystack, then recorded in the dashboard.

Without a Paystack key, online payment is off and customers can send the order on WhatsApp, which the site states is not a confirmation.

### 4. First sign-in

Go to `/admin` and work through the checklist on the **Today** screen.

## Where things are

```
api/index.js      Vercel entry point
server.js         Local server
src/              App, database, order and payment logic, page templates
public/           Styles, browser scripts, fonts, images
scripts/          Demo and owner-account tools
tests/            Automated tests
```

Money is stored as whole kobo and totals are always calculated on the server. Times use Africa/Lagos.

Anyone holding an order's private link can view that order. The page does not show the phone number or email.
