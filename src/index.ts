import { drizzle } from 'drizzle-orm/d1'
import app from './webhook'
import { reconcilePendingTransactions } from './recovery'

type Env = {
  DB: D1Database
  PAYSTACK_SECRET_KEY: string
}

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    const db = drizzle(env.DB)
    ctx.waitUntil(
      reconcilePendingTransactions(db, env.PAYSTACK_SECRET_KEY).then((result) => {
        console.log('reconcile.complete', result)
      })
    )
  },
}
