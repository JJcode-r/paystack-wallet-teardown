import { Hono } from 'hono'
import { drizzle } from 'drizzle-orm/d1'
import { eq } from 'drizzle-orm'
import { webhookEvents } from './db/schema'
import { creditWallet } from './credit'

type Bindings = {
  DB: D1Database
  PAYSTACK_SECRET_KEY: string
}

type PaystackEvent = {
  event: string
  data: {
    id: number
    reference: string
    amount: number
    status: string
    customer: { email: string }
    metadata?: { userId?: string }
  }
}

const app = new Hono<{ Bindings: Bindings }>()

async function verifySignature(
  rawBody: string,
  signature: string | undefined,
  secret: string
): Promise<boolean> {
  if (!signature) return false

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign']
  )

  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody))
  const expected = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('')

  return timingSafeEqual(expected, signature)
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

app.post('/webhooks/paystack', async (c) => {
  const rawBody = await c.req.text()
  const signature = c.req.header('x-paystack-signature')

  const valid = await verifySignature(rawBody, signature, c.env.PAYSTACK_SECRET_KEY)
  if (!valid) {
    return c.json({ error: 'Invalid signature' }, 401)
  }

  const payload = JSON.parse(rawBody) as PaystackEvent
  const db = drizzle(c.env.DB)
  const eventId = String(payload.data.id)

  const already = await db
    .select({ id: webhookEvents.id })
    .from(webhookEvents)
    .where(eq(webhookEvents.eventId, eventId))
    .limit(1)

  if (already.length > 0) {
    return c.json({ status: 'already_processed' }, 200)
  }

  if (payload.event === 'charge.success') {
    await creditWallet(db, {
      eventId,
      reference: payload.data.reference,
      amountKobo: payload.data.amount,
      userId: payload.data.metadata?.userId,
    })
  }

  return c.json({ status: 'ok' }, 200)
})

export default app
