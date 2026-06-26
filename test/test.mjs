import assert from 'node:assert'
import { computeSignature, verifySignature, timingSafeEqual, createWalletStore } from './logic.mjs'

let passed = 0
let failed = 0

async function test(name, fn) {
  try {
    await fn()
    console.log(`PASS  ${name}`)
    passed++
  } catch (err) {
    console.log(`FAIL  ${name}`)
    console.log(`      ${err.message}`)
    failed++
  }
}

const SECRET = 'sk_test_example_secret_key_value'

await test('valid signature passes', async () => {
  const body = JSON.stringify({ event: 'charge.success', data: { id: 1 } })
  const sig = await computeSignature(body, SECRET)
  assert.strictEqual(await verifySignature(body, sig, SECRET), true)
})

await test('tampered body fails verification', async () => {
  const body = JSON.stringify({ event: 'charge.success', data: { id: 1 } })
  const sig = await computeSignature(body, SECRET)
  const tampered = JSON.stringify({ event: 'charge.success', data: { id: 999 } })
  assert.strictEqual(await verifySignature(tampered, sig, SECRET), false)
})

await test('missing signature fails', async () => {
  const body = JSON.stringify({ event: 'charge.success' })
  assert.strictEqual(await verifySignature(body, undefined, SECRET), false)
})

await test('wrong secret fails', async () => {
  const body = JSON.stringify({ data: { id: 1 } })
  const sig = await computeSignature(body, SECRET)
  assert.strictEqual(await verifySignature(body, sig, 'wrong_secret'), false)
})

await test('timingSafeEqual rejects different lengths', () => {
  assert.strictEqual(timingSafeEqual('abc', 'abcd'), false)
})

await test('timingSafeEqual accepts identical', () => {
  assert.strictEqual(timingSafeEqual('abc123', 'abc123'), true)
})

await test('credit increases balance correctly', () => {
  const store = createWalletStore()
  store.addWallet('user_1', 0)
  const r = store.credit({ eventId: 'evt_1', reference: 'ref_1', amountKobo: 500000, userId: 'user_1' })
  assert.strictEqual(r.credited, true)
  assert.strictEqual(store.getBalance('user_1'), 500000)
})

await test('duplicate event does not double-credit', () => {
  const store = createWalletStore()
  store.addWallet('user_1', 1000)
  store.credit({ eventId: 'evt_1', reference: 'ref_1', amountKobo: 500000, userId: 'user_1' })
  const second = store.credit({ eventId: 'evt_1', reference: 'ref_1', amountKobo: 500000, userId: 'user_1' })
  assert.strictEqual(second.credited, false)
  assert.strictEqual(second.reason, 'duplicate')
  assert.strictEqual(store.getBalance('user_1'), 501000)
})

await test('duplicate reference blocked even with new event id', () => {
  const store = createWalletStore()
  store.addWallet('user_1', 0)
  store.credit({ eventId: 'evt_1', reference: 'ref_1', amountKobo: 500000, userId: 'user_1' })
  const r = store.credit({ eventId: 'evt_2', reference: 'ref_1', amountKobo: 500000, userId: 'user_1' })
  assert.strictEqual(r.credited, false)
  assert.strictEqual(r.reason, 'duplicate_reference')
  assert.strictEqual(store.getBalance('user_1'), 500000)
})

await test('credit to missing wallet fails cleanly', () => {
  const store = createWalletStore()
  const r = store.credit({ eventId: 'evt_1', reference: 'ref_1', amountKobo: 500000, userId: 'ghost' })
  assert.strictEqual(r.credited, false)
  assert.strictEqual(r.reason, 'wallet_not_found')
})

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed > 0 ? 1 : 0)
