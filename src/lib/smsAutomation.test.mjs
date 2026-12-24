import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyOwnAccountRule, normalizeSmsAutomation, touchesOwnAccount } from './smsAutomation.js'

const sent = (raw, counterparty = '') => ({ kind: 'expense', raw, counterparty, label: 'Money sent' })

test('wallet-to-bank wording is a transfer', () => {
  const tx = applyOwnAccountRule(sent('You have transferred UGX 200,000 Wallet to Bank to Stanbic A/C 9030012345678.'), [])
  assert.equal(tx.kind, 'transfer')
  assert.equal(tx.label, 'Between your accounts')
})

test('your own phone number in any format', () => {
  assert.ok(touchesOwnAccount(sent('You have sent UGX 50,000 to 256772123456 JANE DOE.'), ['0772 123 456']))
  assert.ok(!touchesOwnAccount(sent('You have sent UGX 50,000 to 256772999999 PAUL K.'), ['0772 123 456']))
})

test('masked account number matches on its last digits', () => {
  assert.ok(touchesOwnAccount(sent('UGX 300,000 debited from A/C ****5678 to A/C ****4321.'), ['9030004321']))
  assert.ok(touchesOwnAccount(sent('Transfer to account ending 4321 successful UGX 10,000'), ['4321']))
})

test('your own name as the counterparty', () => {
  assert.ok(touchesOwnAccount(sent('You have sent UGX 20,000 to Amina Nakato', 'Amina Nakato'), ['amina nakato']))
  assert.ok(!touchesOwnAccount(sent('Paid UGX 20,000 to Shoprite', 'Shoprite'), ['amina nakato']))
})

test('ordinary payments stay expenses; skips stay skips', () => {
  assert.equal(applyOwnAccountRule(sent('You have paid UGX 45,000 to SHELL NAKAWA', 'Shell Nakawa'), ['0772123456']).kind, 'expense')
  assert.equal(applyOwnAccountRule({ kind: 'skip', raw: 'wallet to bank' }, []).kind, 'skip')
})

test('settings are cleaned up', () => {
  assert.deepEqual(normalizeSmsAutomation({ own_accounts: [' 0772 ', '', '0772'], auto_senders: ['MTN MoMo', 'Hacker'] }), {
    own_accounts: ['0772'],
    auto_senders: ['MTN MoMo'],
  })
  assert.deepEqual(normalizeSmsAutomation(null), { own_accounts: [], auto_senders: [] })
})

test('earmark://sms links carry the text and an optional sender', async () => {
  const { smsTextFromUrl, smsSenderFromUrl } = await import('./native.js')
  const url = 'earmark://sms?text=You%20have%20received%20UGX%2050%2C000&from=MTN%20MoMo'
  assert.equal(smsTextFromUrl(url), 'You have received UGX 50,000')
  assert.equal(smsSenderFromUrl(url), 'MTN MoMo')
  assert.equal(smsSenderFromUrl('earmark://sms?text=hi'), null)
  assert.equal(smsSenderFromUrl('https://x.test/?from=MTN'), null)
})
