import { webcrypto } from 'node:crypto'
const crypto = webcrypto

export async function computeSignature(rawBody, secret) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign']
  )
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody))
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

export async function verifySignature(rawBody, signature, secret) {
  if (!signature) return false
  const expected = await computeSignature(rawBody, secret)
  return timingSafeEqual(expected, signature)
}

export function createWalletStore() {
  const wallets = new Map()
  const transactions = new Map()
  const seenEvents = new Set()

  return {
    addWallet(userId, balanceKobo = 0) {
      const id = `w_${userId}`
      wallets.set(id, { id, userId, balanceKobo })
      return id
    },
    getBalance(userId) {
      return wallets.get(`w_${userId}`)?.balanceKobo ?? null
    },
    credit({ eventId, reference, amountKobo, userId }) {
      if (seenEvents.has(eventId)) {
        return { credited: false, reason: 'duplicate' }
      }
      if (transactions.has(reference)) {
        return { credited: false, reason: 'duplicate_reference' }
      }
      const wallet = wallets.get(`w_${userId}`)
      if (!wallet) {
        return { credited: false, reason: 'wallet_not_found' }
      }
      seenEvents.add(eventId)
      transactions.set(reference, { reference, amountKobo, status: 'success' })
      wallet.balanceKobo += amountKobo
      return { credited: true, balance: wallet.balanceKobo }
    },
  }
}
