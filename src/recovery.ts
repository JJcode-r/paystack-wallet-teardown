import { eq, and, lt } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'
import { transactions, webhookEvents } from './db/schema'
import { creditWallet } from './credit'

type PaystackVerifyResponse = {
  status: boolean
  data: {
    id: number
    reference: string
    amount: number
    status: 'success' | 'failed' | 'abandoned'
    customer: { email: string }
    metadata?: { userId?: string }
  }
}

async function verifyTransaction(
  reference: string,
  secretKey: string
): Promise<PaystackVerifyResponse> {
  const res = await fetch(`https://api.paystack.co/transaction/verify/${reference}`, {
    headers: { Authorization: `Bearer ${secretKey}` },
  })

  if (!res.ok) {
    throw new Error(`Paystack verify failed for ${reference}: ${res.status}`)
  }

  return res.json()
}

export async function reconcilePendingTransactions(
  db: DrizzleD1Database,
  secretKey: string,
  olderThanMinutes = 10
): Promise<{ checked: number; recovered: number; failed: number }> {
  const cutoff = new Date(Date.now() - olderThanMinutes * 60_000)

  const pending = await db
    .select()
    .from(transactions)
    .where(and(eq(transactions.status, 'pending'), lt(transactions.createdAt, cutoff)))
    .limit(100)

  let recovered = 0
  let failed = 0

  for (const tx of pending) {
    const result = await verifyTransaction(tx.reference, secretKey)

    if (result.data.status === 'success') {
      const seen = await db
        .select({ id: webhookEvents.id })
        .from(webhookEvents)
        .where(eq(webhookEvents.eventId, String(result.data.id)))
        .limit(1)

      if (seen.length === 0) {
        await creditWallet(db, {
          eventId: String(result.data.id),
          reference: result.data.reference,
          amountKobo: result.data.amount,
          userId: result.data.metadata?.userId,
        })
        recovered++
      }
    } else if (result.data.status === 'failed' || result.data.status === 'abandoned') {
      await db
        .update(transactions)
        .set({ status: 'failed' })
        .where(eq(transactions.id, tx.id))
      failed++
    }
  }

  return { checked: pending.length, recovered, failed }
}
