# Setup

How to run and deploy this Paystack → wallet-credit Worker on Cloudflare.

## Requirements

- Node.js 18 or later (`node --version`)
- A Cloudflare account
- A Paystack account with API keys

## Install

```bash
npm install
```

## Cloudflare D1

Authenticate, then create the database:

```bash
npx wrangler login
npx wrangler d1 create wallet_db
```

`d1 create` returns a `database_id`. Copy it into `wrangler.toml`, replacing `REPLACE_WITH_YOUR_D1_DATABASE_ID`.

Apply the schema to both the local and remote databases:

```bash
npx wrangler d1 migrations apply wallet_db --local
npx wrangler d1 migrations apply wallet_db --remote
```

## Secrets

For local development, copy the example file and add your Paystack test key:

```bash
cp .dev.vars.example .dev.vars
```

For production, set it as a Worker secret (never commit it):

```bash
npx wrangler secret put PAYSTACK_SECRET_KEY
```

## Run

```bash
npm run dev          # local Worker at http://localhost:8787
node test/test.mjs   # signature + idempotency tests
npm run typecheck
npm run deploy       # deploy to Cloudflare
```

## Connect Paystack

After deploying, your Worker is live at a `*.workers.dev` URL. In the Paystack dashboard, set the webhook URL to:

```
https://<your-worker>.workers.dev/webhooks/paystack
```

Paystack signs every event with your secret key; the Worker verifies the signature before processing.

## Schema changes

1. Edit `src/db/schema.ts`
2. `npm run db:generate` to create a migration
3. `npx wrangler d1 migrations apply wallet_db --local` then `--remote`

Migrations are the only path to change the database. Never edit it by hand.
