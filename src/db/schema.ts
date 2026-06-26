import { sqliteTable, text, integer, index, uniqueIndex } from 'drizzle-orm/sqlite-core'

export const wallets = sqliteTable('wallets', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().unique(),
  balanceKobo: integer('balance_kobo').notNull().default(0),
  currency: text('currency').notNull().default('NGN'),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
})

export const transactions = sqliteTable(
  'transactions',
  {
    id: text('id').primaryKey(),
    walletId: text('wallet_id').notNull().references(() => wallets.id),
    reference: text('reference').notNull(),
    amountKobo: integer('amount_kobo').notNull(),
    type: text('type', { enum: ['credit', 'debit'] }).notNull(),
    status: text('status', { enum: ['pending', 'success', 'failed', 'reversed'] })
      .notNull()
      .default('pending'),
    provider: text('provider').notNull().default('paystack'),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  },
  (t) => ({
    referenceIdx: uniqueIndex('tx_reference_idx').on(t.reference),
    walletIdx: index('tx_wallet_idx').on(t.walletId),
    statusIdx: index('tx_status_idx').on(t.status),
  })
)

export const webhookEvents = sqliteTable(
  'webhook_events',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id').notNull(),
    reference: text('reference'),
    eventType: text('event_type').notNull(),
    processedAt: integer('processed_at', { mode: 'timestamp' }).notNull(),
  },
  (t) => ({
    eventIdIdx: uniqueIndex('webhook_event_id_idx').on(t.eventId),
  })
)

export type Wallet = typeof wallets.$inferSelect
export type Transaction = typeof transactions.$inferSelect
export type WebhookEvent = typeof webhookEvents.$inferSelect
