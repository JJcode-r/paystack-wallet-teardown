import { eq, sql } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'
import { wallets, transactions, webhookEvents } from './db/schema'

type CreditInput = {
  eventId: string
  reference: string
  amountKobo: number
  userId?: string
}

export class CreditError extends Error {
  constructor(message: string, public readonly context: Record<string, unknown> = {}) {
    super(message)
    this.name = 'CreditError'
  }
}

export async function creditWallet(
  db: DrizzleD1Database,
  input: CreditInput
): Promise<{ credited: boolean }> {
  if (!input.userId) {
    throw new CreditError('Missing userId in webhook metadata', {
      reference: input.reference,
    })
  }

  const wallet = await db
    .select()
    .from(wallets)
    .where(eq(wallets.userId, input.userId))
    .limit(1)
    .then((rows) => rows[0])

  if (!wallet) {
    throw new CreditError('Wallet not found', { userId: input.userId })
  }

  const now = new Date()

  try {
    await db.batch([
      db.insert(webhookEvents).values({
        id: crypto.randomUUID(),
        eventId: input.eventId,
        reference: input.reference,
        eventType: 'charge.success',
        processedAt: now,
      }),
      db.insert(transactions).values({
        id: crypto.randomUUID(),
        walletId: wallet.id,
        reference: input.reference,
        amountKobo: input.amountKobo,
        type: 'credit',
        status: 'success',
        provider: 'paystack',
        createdAt: now,
      }),
      db
        .update(wallets)
        .set({
          balanceKobo: sql`${wallets.balanceKobo} + ${input.amountKobo}`,
          updatedAt: now,
        })
        .where(eq(wallets.id, wallet.id)),
    ])
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (message.includes('UNIQUE') || message.includes('2067')) {
      return { credited: false }
    }
    throw new CreditError('Batch credit failed', { reference: input.reference, cause: message })
  }

  return { credited: true }
}
