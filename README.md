# Paystack → Wallet Credit: A Payment Integration Teardown

I've watched a wallet top-up fail silently in production. The customer pays, Paystack confirms the charge, and the balance never moves. Now you've got an angry user, a manual refund, and no idea how many others hit the same thing before you noticed.

This repo is how I stopped that from happening. It's the sanitized core of a flow I run in production on a multi-service marketplace — Paystack charge in, wallet credited, money never lost. I've stripped the client data and kept the engineering.

## The flow

```mermaid
sequenceDiagram
    participant C as Customer
    participant P as Paystack
    participant W as Webhook (Worker)
    participant DB as D1 (atomic batch)
    participant R as Recovery Cron

    C->>P: Pays for wallet top-up
    P->>W: POST charge.success + x-paystack-signature
    W->>W: Verify HMAC-SHA512 (timing-safe)
    W->>DB: Seen this event_id before?
    alt Already processed
        DB-->>W: Yes
        W-->>P: 200 (no double credit)
    else New event
        W->>DB: batch: insert event + tx + credit balance
        DB-->>W: all committed, or none
        W-->>P: 200
    end
    Note over P,W: Webhook dropped / never arrived?
    R->>P: verify pending references
    P-->>R: status: success
    R->>DB: Credit if not already credited
```

## What breaks in payment flows, and how this handles it

**Anyone can POST to your webhook URL.** So every request gets its HMAC-SHA512 checked against the raw body before I parse a single field. The comparison is timing-safe. If you verify against re-serialized JSON instead of the raw bytes, the signature won't match — that's a mistake I see a lot, so the code reads the raw body first and verifies that exact string.

**Paystack retries webhooks. You will get duplicates.** That's not an edge case, it's how at-least-once delivery works. The idempotency key is the Paystack event ID, enforced by a unique constraint at the database level. If a duplicate slips through the read check during a race, the constraint catches it and the credit becomes a no-op. I don't trust the SELECT to be the gate — the database is.

**A crash mid-write is the bug that loses money.** Credit the balance, then crash before recording the transaction, and now your books don't match your wallets. So the balance update, the transaction row, and the event record all go through a single D1 batch — they commit together or not at all.

**Webhooks get dropped.** Your Worker restarts, Paystack's delivery fails, whatever. A recovery cron re-checks pending references against Paystack's verify endpoint and credits anything that actually succeeded. A missed webhook costs a 10-minute delay instead of a lost top-up and a support ticket. This is the part most integrations skip, and it's the part that matters most.

## A note on D1

If you're porting this: D1's Drizzle driver doesn't support `db.transaction()` with a callback — that throws at runtime. Use `db.batch([...])` for atomicity. I learned that one the hard way. The rest of the patterns port cleanly to Postgres and any Node framework; the engineering isn't provider-specific.

## Stack

Cloudflare Workers · Hono · D1 · Drizzle ORM · TypeScript.

## Tests

The signature verification and idempotency logic run as plain Node tests — no Workers runtime needed. `node test.mjs`. The D1 batch path needs `wrangler dev` with a real binding to exercise end to end.

---

Built by [globethedev](https://globethedev.netlify.app). I build the systems that get startups paid. `hello@gemynd.com`
