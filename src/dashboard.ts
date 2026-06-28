import { Hono } from 'hono';
import { drizzle } from 'drizzle-orm/d1';
import { desc, eq } from 'drizzle-orm';
import { webhookEvents, transactions } from './db/schema';
import { creditWallet } from './credit';
import { reconcilePendingTransactions } from './recovery';

type Bindings = {
  DB: D1Database;
  PAYSTACK_SECRET_KEY: string;
  __STATIC_CONTENT: KVNamespace;
};

const dashboard = new Hono<{ Bindings: Bindings }>();

dashboard.get('/', async (c) => {
  const html = await c.env.__STATIC_CONTENT.get('dashboard.html', 'text');
  if (!html) return c.text('Dashboard not found', 404);
  return c.html(html);
});

dashboard.get('/events', async (c) => {
  const db = drizzle(c.env.DB);

  const rows = await db
    .select({
      eventId: webhookEvents.eventId,
      reference: webhookEvents.reference,
      eventType: webhookEvents.eventType,
      processedAt: webhookEvents.processedAt,
      amountKobo: transactions.amountKobo,
      status: transactions.status,
    })
    .from(webhookEvents)
    .leftJoin(transactions, eq(webhookEvents.reference, transactions.reference))
    .orderBy(desc(webhookEvents.processedAt))
    .limit(50);

  return c.json({ events: rows });
});

dashboard.post('/simulate', async (c) => {
  const body = await c.req.json<{
    reference: string;
    amountKobo: number;
    userId: string;
  }>();

  if (!body.reference || !body.amountKobo || !body.userId) {
    return c.json(
      { error: 'reference, amountKobo and userId are required' },
      400
    );
  }

  const db = drizzle(c.env.DB);
  const eventId = `sim_${body.reference}_${Date.now()}`;

  try {
    const result = await creditWallet(db, {
      eventId,
      reference: body.reference,
      amountKobo: body.amountKobo,
      userId: body.userId,
    });

    if (!result.credited) {
      return c.json({ status: 'already_processed' });
    }

    return c.json({ status: 'ok', reference: body.reference });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ error: message }, 500);
  }
});

dashboard.post('/recovery', async (c) => {
  const db = drizzle(c.env.DB);
  const result = await reconcilePendingTransactions(
    db,
    c.env.PAYSTACK_SECRET_KEY
  );
  return c.json(result);
});

export default dashboard;
