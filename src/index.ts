import { desc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { Hono } from 'hono';
import { creditWallet } from './credit';
import { transactions, wallets, webhookEvents } from './db/schema';
import { reconcilePendingTransactions } from './recovery';
import webhookApp from './webhook';

type Env = {
  DB: D1Database;
  PAYSTACK_SECRET_KEY: string;
};

const app = new Hono<{ Bindings: Env }>();

app.get('/', (c) => {
  return c.html(HTML);
});

app.get('/events', async (c) => {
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

app.post('/simulate', async (c) => {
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

  const wallet = await db
    .select()
    .from(wallets)
    .where(eq(wallets.userId, body.userId))
    .limit(1)
    .then((r) => r[0]);

  if (!wallet) {
    await db.insert(wallets).values({
      id: crypto.randomUUID(),
      userId: body.userId,
      balanceKobo: 0,
      currency: 'NGN',
      updatedAt: new Date(),
    });
  }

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

app.post('/recovery', async (c) => {
  const db = drizzle(c.env.DB);
  const result = await reconcilePendingTransactions(
    db,
    c.env.PAYSTACK_SECRET_KEY
  );
  return c.json(result);
});

app.route('/', webhookApp);

export default {
  fetch: app.fetch,
  async scheduled(
    _event: ScheduledController,
    env: Env,
    ctx: ExecutionContext
  ) {
    const db = drizzle(env.DB);
    ctx.waitUntil(
      reconcilePendingTransactions(db, env.PAYSTACK_SECRET_KEY).then(
        (result) => {
          console.log('reconcile.complete', result);
        }
      )
    );
  },
};

const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Paystack → Wallet · Live Demo</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Cabinet+Grotesk:wght@400;500;700;900&family=DM+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
:root{
  --bg:#07070F;--accent:#7EE8C3;--accent-2:#5B6EF5;
  --ink:#F0EFF8;--ink-2:rgba(240,239,248,0.6);--ink-3:rgba(240,239,248,0.32);
  --border:rgba(255,255,255,0.08);--border-hi:rgba(255,255,255,0.16);
  --surface:rgba(255,255,255,0.04);--surface-b:rgba(255,255,255,0.07);
  --accent-glow:rgba(126,232,195,0.15);--danger:#FF6B6B;--warn:#F5B942;
  --mono:'DM Mono',monospace;--display:'Cabinet Grotesk',sans-serif;
  --ease:cubic-bezier(0.16,1,0.3,1);--ease-spring:cubic-bezier(0.34,1.56,0.64,1);
}
html{background:var(--bg);color:var(--ink);font-family:var(--display);font-size:14px;line-height:1.6;-webkit-font-smoothing:antialiased;}
body{min-height:100dvh;overflow-x:hidden;position:relative;}
.bg-canvas{position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden;}
.blob{position:absolute;border-radius:50%;filter:blur(90px);opacity:0.6;animation:drift 20s ease-in-out infinite alternate;will-change:transform;}
.blob-1{width:600px;height:600px;background:#1A0B3B;top:-200px;left:-150px;animation-duration:22s;}
.blob-2{width:500px;height:500px;background:#0B2238;top:30%;right:-100px;animation-duration:18s;animation-delay:-8s;}
.blob-3{width:400px;height:400px;background:#0F1F0E;bottom:-100px;left:30%;animation-duration:25s;animation-delay:-14s;}
.blob-4{width:300px;height:300px;background:rgba(94,56,200,0.4);top:60%;left:10%;animation-duration:16s;animation-delay:-5s;}
@keyframes drift{0%{transform:translate(0,0) scale(1)}33%{transform:translate(40px,-30px) scale(1.05)}66%{transform:translate(-20px,20px) scale(0.97)}100%{transform:translate(30px,40px) scale(1.03)}}
.bg-canvas::after{content:'';position:absolute;inset:0;background-image:url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noise)' opacity='1'/%3E%3C/svg%3E");opacity:0.025;pointer-events:none;}
.layer{position:relative;z-index:1;}
header{display:flex;align-items:center;justify-content:space-between;padding:20px 32px;border-bottom:1px solid var(--border);backdrop-filter:blur(20px);background:rgba(7,7,15,0.6);position:sticky;top:0;z-index:100;}
.logo{display:flex;align-items:center;gap:10px;}
.logo-mark{width:28px;height:28px;border-radius:7px;background:linear-gradient(135deg,var(--accent),var(--accent-2));display:flex;align-items:center;justify-content:center;}
.logo-text{font-size:15px;font-weight:700;letter-spacing:-0.03em;color:var(--ink);}
.logo-text span{color:var(--accent);font-weight:400;}
.live-badge{display:flex;align-items:center;gap:7px;font-family:var(--mono);font-size:11px;color:var(--ink-3);padding:4px 12px;border:1px solid var(--border);border-radius:99px;background:var(--surface);}
.live-dot{width:6px;height:6px;border-radius:50%;background:var(--ink-3);transition:background 0.4s,box-shadow 0.4s;}
.live-dot.on{background:var(--accent);box-shadow:0 0 8px var(--accent);animation:pulse-dot 2s ease-in-out infinite;}
@keyframes pulse-dot{0%,100%{box-shadow:0 0 8px var(--accent)}50%{box-shadow:0 0 16px var(--accent)}}
.gh-link{font-family:var(--mono);font-size:11px;color:var(--ink-3);text-decoration:none;transition:color 0.2s;}
.gh-link:hover{color:var(--ink);}
.hero{padding:80px 32px 60px;max-width:760px;margin:0 auto;}
.hero-eyebrow{font-family:var(--mono);font-size:11px;color:var(--accent);letter-spacing:0.1em;text-transform:uppercase;margin-bottom:20px;display:flex;align-items:center;gap:8px;}
.hero-eyebrow::before{content:'';width:24px;height:1px;background:var(--accent);opacity:0.6;}
.hero-title{font-size:clamp(36px,6vw,60px);font-weight:900;letter-spacing:-0.04em;line-height:1.05;color:var(--ink);margin-bottom:20px;}
.hero-title em{font-style:normal;background:linear-gradient(135deg,var(--accent) 0%,var(--accent-2) 100%);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;}
.hero-sub{font-size:16px;color:var(--ink-2);max-width:480px;line-height:1.7;}
main{max-width:760px;margin:0 auto;padding:0 32px 100px;display:flex;flex-direction:column;gap:48px;}
.card{background:var(--surface);border:1px solid var(--border);border-radius:16px;padding:28px;backdrop-filter:blur(12px);position:relative;overflow:hidden;transition:border-color 0.3s;}
.card:hover{border-color:var(--border-hi);}
.card::before{content:'';position:absolute;top:0;left:0;right:0;height:1px;background:linear-gradient(90deg,transparent,rgba(255,255,255,0.12),transparent);}
.card-title{font-size:18px;font-weight:700;letter-spacing:-0.03em;color:var(--ink);margin-bottom:6px;}
.card-desc{font-size:13px;color:var(--ink-2);margin-bottom:24px;line-height:1.65;max-width:500px;}
.flow{display:flex;align-items:center;margin:0 0 20px;}
.flow-node{display:flex;flex-direction:column;align-items:center;gap:6px;flex:1;min-width:70px;}
.flow-icon{width:40px;height:40px;border-radius:10px;border:1px solid var(--border);background:var(--surface);display:flex;align-items:center;justify-content:center;font-size:17px;transition:border-color 0.3s,background 0.3s,box-shadow 0.3s;}
.flow-node.active .flow-icon{border-color:var(--accent);background:var(--accent-glow);box-shadow:0 0 20px var(--accent-glow);}
.flow-node.done .flow-icon{border-color:rgba(126,232,195,0.5);background:rgba(126,232,195,0.08);}
.flow-label{font-family:var(--mono);font-size:10px;color:var(--ink-3);text-align:center;letter-spacing:0.04em;transition:color 0.3s;}
.flow-node.active .flow-label,.flow-node.done .flow-label{color:var(--accent);}
.flow-arrow{flex-shrink:0;display:flex;align-items:center;padding:0 4px;padding-bottom:22px;}
.flow-arrow-line{width:24px;height:1px;background:var(--border);position:relative;transition:background 0.3s;}
.flow-arrow-line.lit{background:var(--accent);}
.flow-arrow-line::after{content:'';position:absolute;right:-4px;top:-3px;width:0;height:0;border-top:3px solid transparent;border-bottom:3px solid transparent;border-left:5px solid var(--border);transition:border-left-color 0.3s;}
.flow-arrow-line.lit::after{border-left-color:var(--accent);}
.flow-arrow-line.traveling::before{content:'';position:absolute;left:0;top:-2px;width:6px;height:5px;border-radius:50%;background:var(--accent);box-shadow:0 0 6px var(--accent);animation:travel 0.5s var(--ease) forwards;}
@keyframes travel{from{left:0;opacity:1}to{left:20px;opacity:0}}
.sim-fields{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:16px;}
.field{display:flex;flex-direction:column;gap:5px;}
.field label{font-family:var(--mono);font-size:10px;color:var(--ink-3);letter-spacing:0.06em;text-transform:uppercase;}
.field input{background:rgba(255,255,255,0.05);border:1px solid var(--border);border-radius:8px;color:var(--ink);font-family:var(--mono);font-size:12px;padding:9px 12px;outline:none;transition:border-color 0.15s,background 0.15s;width:100%;}
.field input:focus{border-color:var(--border-hi);background:rgba(255,255,255,0.07);}
.field input::placeholder{color:var(--ink-3);}
.btn-row{display:flex;align-items:center;gap:10px;margin-bottom:14px;}
.btn{display:inline-flex;align-items:center;gap:7px;font-family:var(--display);font-size:13px;font-weight:700;padding:9px 20px;border-radius:9px;border:none;cursor:pointer;transition:transform 0.12s var(--ease-spring),opacity 0.15s;letter-spacing:-0.01em;user-select:none;}
.btn-primary{background:linear-gradient(135deg,var(--accent) 0%,#4ECFA8 100%);color:#071A12;}
.btn-primary:hover{opacity:0.9;}
.btn-primary:active{transform:scale(0.95);}
.btn-primary:disabled{opacity:0.4;cursor:not-allowed;transform:none;}
.btn-ghost{background:var(--surface-b);border:1px solid var(--border);color:var(--ink-2);}
.btn-ghost:hover{background:rgba(255,255,255,0.1);}
.btn-ghost:active{transform:scale(0.96);}
.sim-status{font-family:var(--mono);font-size:12px;padding:10px 14px;border-radius:8px;border:1px solid var(--border);background:rgba(255,255,255,0.03);color:var(--ink-3);transition:border-color 0.25s,color 0.25s,background 0.25s;min-height:40px;display:flex;align-items:center;}
.sim-status.ok{border-color:rgba(126,232,195,0.3);color:var(--accent);background:rgba(126,232,195,0.05);}
.sim-status.err{border-color:rgba(255,107,107,0.3);color:var(--danger);background:rgba(255,107,107,0.05);}
.log-cols{display:grid;grid-template-columns:80px 1fr 90px 90px;gap:12px;padding:0 4px 10px;border-bottom:1px solid var(--border);}
.log-col-label{font-family:var(--mono);font-size:10px;color:var(--ink-3);letter-spacing:0.06em;text-transform:uppercase;}
.log-list{min-height:180px;display:flex;flex-direction:column;}
.log-empty{flex:1;display:flex;align-items:center;justify-content:center;min-height:160px;font-family:var(--mono);font-size:12px;color:var(--ink-3);border:1px dashed rgba(255,255,255,0.06);border-radius:10px;margin-top:8px;}
.log-row{display:grid;grid-template-columns:80px 1fr 90px 90px;gap:12px;padding:11px 4px;border-bottom:1px solid rgba(255,255,255,0.04);align-items:center;animation:row-enter 0.35s var(--ease) both;}
.log-row:last-child{border-bottom:none;}
@keyframes row-enter{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:translateY(0)}}
.log-cell{font-family:var(--mono);font-size:11px;color:var(--ink-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.log-cell.bright{color:var(--ink);font-size:12px;}
.badge{display:inline-flex;align-items:center;font-family:var(--mono);font-size:10px;font-weight:500;padding:3px 8px;border-radius:5px;letter-spacing:0.04em;text-transform:uppercase;}
.badge.success{background:rgba(126,232,195,0.1);color:var(--accent);border:1px solid rgba(126,232,195,0.2);}
.badge.duplicate{background:rgba(245,185,66,0.1);color:var(--warn);border:1px solid rgba(245,185,66,0.2);}
.badge.failed{background:rgba(255,107,107,0.1);color:var(--danger);border:1px solid rgba(255,107,107,0.2);}
.poll-row{display:flex;align-items:center;gap:10px;margin-top:14px;}
.poll-label{font-family:var(--mono);font-size:10px;color:var(--ink-3);white-space:nowrap;}
.poll-track{flex:1;height:2px;background:rgba(255,255,255,0.06);border-radius:1px;overflow:hidden;}
.poll-fill{height:100%;background:var(--accent);width:0%;transition:width 0.1s linear;border-radius:1px;opacity:0.6;}
.stat-row{display:grid;grid-template-columns:repeat(3,1fr);gap:1px;background:var(--border);border-radius:10px;overflow:hidden;margin-bottom:20px;}
.stat-cell{background:rgba(255,255,255,0.03);padding:18px 20px;display:flex;flex-direction:column;gap:6px;}
.stat-name{font-family:var(--mono);font-size:10px;color:var(--ink-3);text-transform:uppercase;letter-spacing:0.08em;}
.stat-val{font-family:var(--display);font-size:32px;font-weight:900;letter-spacing:-0.04em;color:var(--ink);line-height:1;transition:color 0.3s;}
.stat-val.accent{color:var(--accent);}
.stat-val.warn{color:var(--warn);}
.stat-hint{font-size:11px;color:var(--ink-3);font-family:var(--mono);}
.recovery-out{font-family:var(--mono);font-size:12px;color:var(--ink-3);margin-top:12px;min-height:18px;transition:color 0.2s;}
.recovery-out.ok{color:var(--accent);}
.steps{display:flex;flex-direction:column;}
.step{display:grid;grid-template-columns:28px 1fr;gap:16px;padding:22px 0;border-bottom:1px solid rgba(255,255,255,0.05);}
.step:last-child{border-bottom:none;}
.step-n{font-family:var(--mono);font-size:11px;color:var(--ink-3);padding-top:1px;}
.step-body{display:flex;flex-direction:column;gap:8px;}
.step-h{font-size:14px;font-weight:700;letter-spacing:-0.02em;color:var(--ink);}
.step-p{font-size:12px;color:var(--ink-2);line-height:1.65;max-width:500px;}
pre.snippet{background:rgba(0,0,0,0.4);border:1px solid rgba(255,255,255,0.07);border-radius:8px;padding:12px 14px;font-family:var(--mono);font-size:11px;color:var(--ink-2);overflow-x:auto;line-height:1.75;white-space:pre;margin-top:4px;}
.c-green{color:var(--accent);}
.c-str{color:#F5B942;}
.c-dim{color:var(--ink-3);}
footer{border-top:1px solid var(--border);padding:24px 32px;display:flex;justify-content:space-between;align-items:center;font-family:var(--mono);font-size:11px;color:var(--ink-3);position:relative;z-index:1;}
footer a{color:var(--ink-3);text-decoration:none;transition:color 0.2s;}
footer a:hover{color:var(--ink);}
.fade-up{opacity:0;transform:translateY(20px);animation:fade-up 0.6s var(--ease) forwards;}
@keyframes fade-up{to{opacity:1;transform:translateY(0)}}
.d1{animation-delay:0.1s}.d2{animation-delay:0.2s}.d3{animation-delay:0.3s}.d4{animation-delay:0.45s}
@media(max-width:580px){.sim-fields{grid-template-columns:1fr}.log-cols,.log-row{grid-template-columns:70px 1fr 80px}.log-col-label:last-child,.log-cell:last-child{display:none}.stat-row{grid-template-columns:1fr}}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
</style>
</head>
<body>
<div class="bg-canvas">
  <div class="blob blob-1"></div>
  <div class="blob blob-2"></div>
  <div class="blob blob-3"></div>
  <div class="blob blob-4"></div>
</div>
<header class="layer">
  <div class="logo">
    <div class="logo-mark">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2 7L5.5 10.5L12 3.5" stroke="#07070F" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </div>
    <div class="logo-text">paystack<span>→</span>wallet</div>
  </div>
  <div style="display:flex;align-items:center;gap:20px">
    <div class="live-badge">
      <div class="live-dot" id="liveDot"></div>
      <span id="liveText">connecting</span>
    </div>
    <a class="gh-link" href="https://github.com/JJcode-r/paystack-wallet-teardown" target="_blank" rel="noopener">github ↗</a>
  </div>
</header>
<div class="hero layer fade-up">
  <div class="hero-eyebrow">Payment integration teardown</div>
  <h1 class="hero-title">The webhook flow that<br><em>never loses money</em></h1>
  <p class="hero-sub">Signature verification, idempotent credits, and a recovery sweep — built from a production marketplace. Fire a real event and watch it move through the system.</p>
</div>
<main class="layer">
  <div class="card fade-up d1">
    <div class="card-title">Fire a webhook event</div>
    <p class="card-desc">Sends a signed <code style="font-family:var(--mono);font-size:11px;color:var(--accent)">charge.success</code> through the full pipeline. Send the same ref twice to see idempotency block it.</p>
    <div class="flow" id="flowDiagram">
      <div class="flow-node" id="fn-0"><div class="flow-icon">₦</div><div class="flow-label">Paystack</div></div>
      <div class="flow-arrow"><div class="flow-arrow-line" id="fa-0"></div></div>
      <div class="flow-node" id="fn-1"><div class="flow-icon">🔐</div><div class="flow-label">Verify sig</div></div>
      <div class="flow-arrow"><div class="flow-arrow-line" id="fa-1"></div></div>
      <div class="flow-node" id="fn-2"><div class="flow-icon">⚙</div><div class="flow-label">Idempotency</div></div>
      <div class="flow-arrow"><div class="flow-arrow-line" id="fa-2"></div></div>
      <div class="flow-node" id="fn-3"><div class="flow-icon">✓</div><div class="flow-label">Credit</div></div>
    </div>
    <div class="sim-fields">
      <div class="field"><label>Reference</label><input id="simRef" type="text" placeholder="ref_abc123"></div>
      <div class="field"><label>Amount (₦)</label><input id="simAmount" type="number" value="5000" min="1"></div>
      <div class="field"><label>User ID</label><input id="simUserId" type="text" value="user_01"></div>
      <div class="field"><label>Email</label><input id="simEmail" type="text" value="test@example.com"></div>
    </div>
    <div class="btn-row">
      <button class="btn btn-primary" id="simBtn" onclick="simulate()">
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M3 2L10 6L3 10V2Z" fill="currentColor"/></svg>
        Send event
      </button>
      <button class="btn btn-ghost" onclick="randomRef()">Randomize ref</button>
    </div>
    <div class="sim-status" id="simStatus">Awaiting simulation...</div>
  </div>
  <div class="card fade-up d2">
    <div class="card-title">Events log</div>
    <p class="card-desc">Every processed event, deduped by event ID. Polls every 3 seconds.</p>
    <div class="log-cols">
      <span class="log-col-label">Time</span>
      <span class="log-col-label">Reference</span>
      <span class="log-col-label">Amount</span>
      <span class="log-col-label">Status</span>
    </div>
    <div class="log-list" id="logList">
      <div class="log-empty" id="logEmpty">No events yet — send a simulation above</div>
    </div>
    <div class="poll-row">
      <span class="poll-label" id="pollLabel">polling in 3s</span>
      <div class="poll-track"><div class="poll-fill" id="pollFill"></div></div>
    </div>
  </div>
  <div class="card fade-up d3">
    <div class="card-title">Recovery sweep</div>
    <p class="card-desc">Webhooks get dropped. This cron re-checks pending transactions against Paystack's verify endpoint and credits anything that succeeded but whose event never arrived.</p>
    <div class="stat-row">
      <div class="stat-cell"><div class="stat-name">Checked</div><div class="stat-val" id="statC">—</div><div class="stat-hint">pending verified</div></div>
      <div class="stat-cell"><div class="stat-name">Recovered</div><div class="stat-val accent" id="statR">—</div><div class="stat-hint">credits applied</div></div>
      <div class="stat-cell"><div class="stat-name">Failed</div><div class="stat-val warn" id="statF">—</div><div class="stat-hint">marked failed</div></div>
    </div>
    <button class="btn btn-primary" id="recoveryBtn" onclick="runRecovery()">
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M10 6A4 4 0 1 1 6 2V0.5L9.5 3L6 5.5V4A3 3 0 1 0 9 6H10Z" fill="currentColor"/></svg>
      Run sweep now
    </button>
    <div class="recovery-out" id="recoveryOut"></div>
  </div>
  <div class="card fade-up d4">
    <div class="card-title">How the verification works</div>
    <p class="card-desc">The exact flow this Worker runs before crediting a single kobo.</p>
    <div class="steps">
      <div class="step"><div class="step-n">01</div><div class="step-body"><div class="step-h">Raw body first, always</div><div class="step-p">HMAC-SHA512 runs on the exact bytes Paystack sent. Parsing then re-serializing changes whitespace — the signature breaks. Read raw, verify, then parse.</div><pre class="snippet"><span class="c-green">const rawBody</span> = await c.req.text()
<span class="c-green">const sig</span>    = c.req.header(<span class="c-str">'x-paystack-signature'</span>)
<span class="c-green">const valid</span>  = await verifySignature(rawBody, sig, secret)
if (!valid) return c.json({ error: <span class="c-str">'Invalid signature'</span> }, 401)
<span class="c-green">const payload</span> = JSON.parse(rawBody)</pre></div></div>
      <div class="step"><div class="step-n">02</div><div class="step-body"><div class="step-h">HMAC-SHA512 via Web Crypto</div><div class="step-p">Node's crypto module doesn't exist in Workers — crypto.subtle does. Timing-safe XOR comparison prevents timing attacks on digest equality.</div><pre class="snippet">const key = await crypto.subtle.importKey(
  <span class="c-str">'raw'</span>, new TextEncoder().encode(secret),
  { name: <span class="c-str">'HMAC'</span>, hash: <span class="c-str">'SHA-512'</span> }, false, [<span class="c-str">'sign'</span>]
)
<span class="c-dim">// compare with timingSafeEqual(), not ===</span></pre></div></div>
      <div class="step"><div class="step-n">03</div><div class="step-body"><div class="step-h">The database is the idempotency gate</div><div class="step-p">A SELECT-then-INSERT check has a race window. The unique constraint on webhook_events.event_id is the real gate — the batch catches violations and turns duplicates into no-ops.</div><pre class="snippet">await db.batch([
  db.insert(webhookEvents).values({ eventId, ... }), <span class="c-dim">// unique constraint</span>
  db.insert(transactions).values({ reference, ... }),
  db.update(wallets).set({ balanceKobo: sql<span class="c-str">\`balance + \${n}\`</span> })
])
<span class="c-dim">// SQLite error 2067 on duplicate → { credited: false }</span></pre></div></div>
      <div class="step"><div class="step-n">04</div><div class="step-body"><div class="step-h">D1 uses batch, not transaction</div><div class="step-p">Drizzle's D1 driver does not support db.transaction() callbacks — it throws at runtime. db.batch([]) is the correct atomic primitive: all statements commit together or none do.</div></div></div>
    </div>
  </div>
</main>
<footer class="layer">
  <span>Built by <a href="https://globethedev.netlify.app" target="_blank">globethedev</a> · payment integration</span>
  <a href="mailto:globetechwrld@gmail.com">globetechwrld@gmail.com</a>
</footer>
<script>
function randomRef(){
  const c='abcdefghijklmnopqrstuvwxyz0123456789'
  const r=Array.from({length:12},()=>c[Math.floor(Math.random()*c.length)]).join('')
  document.getElementById('simRef').value='ref_'+r
}
function delay(ms){return new Promise(r=>setTimeout(r,ms))}
function resetFlow(){
  for(let i=0;i<4;i++){const n=document.getElementById('fn-'+i);if(n)n.classList.remove('active','done')}
  for(let i=0;i<3;i++){const a=document.getElementById('fa-'+i);if(a)a.classList.remove('lit','traveling')}
}
async function animateFlow(success){
  resetFlow()
  for(let i=0;i<4;i++){
    const node=document.getElementById('fn-'+i)
    if(!node)continue
    node.classList.add('active')
    await delay(200)
    if(i<3){
      const arrow=document.getElementById('fa-'+i)
      if(arrow){arrow.classList.add('traveling');await delay(100);arrow.classList.add('lit');await delay(100);arrow.classList.remove('traveling')}
    }
    if(success){await delay(80);node.classList.remove('active');node.classList.add('done')}
  }
}
function setStatus(type,msg){
  const el=document.getElementById('simStatus')
  el.textContent=msg
  el.className='sim-status'+(type?' '+type:'')
}
async function simulate(){
  const btn=document.getElementById('simBtn')
  const ref=document.getElementById('simRef').value.trim()
  const amount=parseInt(document.getElementById('simAmount').value,10)
  const userId=document.getElementById('simUserId').value.trim()
  if(!ref||!amount||!userId){setStatus('err','✗ Reference, amount and user ID required');return}
  btn.disabled=true
  setStatus('','Sending...')
  animateFlow(false)
  try{
    const res=await fetch('/simulate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({reference:ref,amountKobo:amount*100,userId})})
    const data=await res.json()
    if(res.ok&&data.status==='ok'){
      await animateFlow(true)
      setStatus('ok','✓ Credited · ₦'+amount.toLocaleString()+' → '+userId+' · ref: '+ref)
      fetchEvents()
    } else if(data.status==='already_processed'){
      resetFlow()
      setStatus('ok','↺ Duplicate blocked · '+ref+' already credited — idempotency worked')
    } else {
      resetFlow()
      setStatus('err','✗ '+(data.error||'Unexpected error'))
    }
  }catch{resetFlow();setStatus('err','✗ Network error')}
  finally{btn.disabled=false}
}
async function fetchEvents(){
  try{
    const res=await fetch('/events')
    if(!res.ok)throw new Error()
    const data=await res.json()
    document.getElementById('liveDot').classList.add('on')
    document.getElementById('liveText').textContent='live'
    renderEvents(data.events||[])
  }catch{
    document.getElementById('liveDot').classList.remove('on')
    document.getElementById('liveText').textContent='offline'
  }
}
function renderEvents(list){
  const container=document.getElementById('logList')
  const empty=document.getElementById('logEmpty')
  container.querySelectorAll('.log-row').forEach(r=>r.remove())
  if(!list.length){empty.style.display='flex';return}
  empty.style.display='none'
  list.slice(0,40).forEach((ev,i)=>{
    const row=document.createElement('div')
    row.className='log-row'
    row.style.animationDelay=i<4?i*35+'ms':'0ms'
    const ts=new Date((ev.processedAt||0)*1000)
    const time=ts.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',second:'2-digit'})
    const amt=ev.amountKobo?'₦'+(ev.amountKobo/100).toLocaleString():'—'
    const s=ev.status||'success'
    const sc=s==='success'?'success':s==='duplicate'?'duplicate':'failed'
    row.innerHTML='<div class="log-cell">'+time+'</div><div class="log-cell bright">'+(ev.reference||ev.eventId||'—')+'</div><div class="log-cell">'+amt+'</div><div class="log-cell"><span class="badge '+sc+'">'+s+'</span></div>'
    container.appendChild(row)
  })
}
let countdown=3
setInterval(()=>{
  countdown-=0.1
  document.getElementById('pollFill').style.width=Math.min(((3-countdown)/3)*100,100)+'%'
  if(countdown<=0){
    countdown=3
    fetchEvents()
    document.getElementById('pollLabel').textContent='polling...'
    setTimeout(()=>{document.getElementById('pollLabel').textContent='polling in 3s'},500)
  } else {
    document.getElementById('pollLabel').textContent='polling in '+Math.ceil(countdown)+'s'
  }
},100)
async function runRecovery(){
  const btn=document.getElementById('recoveryBtn')
  const out=document.getElementById('recoveryOut')
  btn.disabled=true
  out.textContent='Running sweep...'
  out.className='recovery-out'
  try{
    const res=await fetch('/recovery',{method:'POST'})
    const data=await res.json()
    document.getElementById('statC').textContent=data.checked??'—'
    document.getElementById('statR').textContent=data.recovered??'—'
    document.getElementById('statF').textContent=data.failed??'—'
    out.textContent='Done · '+data.checked+' checked, '+data.recovered+' recovered, '+data.failed+' failed'
    out.className='recovery-out ok'
    if(data.recovered>0)fetchEvents()
  }catch{out.textContent='Sweep failed — check Worker logs'}
  finally{btn.disabled=false}
}
document.addEventListener('DOMContentLoaded',()=>{randomRef();fetchEvents()})
</script>
</body>
</html>`;
