// Run: npm test
// Message shapes follow MTN MoMo, Airtel Money and Ugandan bank alerts. Names, numbers and IDs are made up.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describeSmsTx, parseSmsMessage, splitSmsMessages, parseSmsMessages } from './smsTransactions.js'

const TODAY = { today: '2026-12-24' }

// [message, expected fields]
export const CASES = [
  // ---------- MTN MoMo ----------
  [
    "Y'ello. You have received UGX 50,000 from JOHN MUKASA (256772123456) on your mobile money account at 2026-12-20 14:32:10. Message: rent share. Your new balance:UGX 120,500. Financial Transaction Id: 18273645501.",
    { kind: 'income', amount: 50000, counterparty: 'John Mukasa', date: '2026-12-20', reason: 'rent share', ref: '18273645501' },
  ],
  [
    "Y'ello. You have sent UGX 20,000 to JANE NAKATO 256701234567 on 2026-12-21 09:10:02. Reason: lunch. Fee:UGX 500, Tax:UGX 100. Your new balance:UGX 99,900. Financial Transaction Id: 18273645502.",
    { kind: 'expense', amount: 20000, fee: 600, counterparty: 'Jane Nakato', date: '2026-12-21', reason: 'lunch' },
  ],
  [
    'You have sent UGX 15,000 to 256701234567 SAMUEL OKELLO. Fee: UGX 500. Your balance is UGX 84,400. ID: 18273645503.',
    { kind: 'expense', amount: 15000, fee: 500, counterparty: 'Samuel Okello' },
  ],
  [
    "Y'ello. You have paid UGX 35,000 to CAFE JAVAS KAMPALA RD (Merchant ID 123456) on 2026-12-22 13:00:00. Fee: UGX 0. New balance: UGX 64,900. Transaction Id: 18273645504.",
    { kind: 'expense', amount: 35000, fee: 0, counterparty: 'Cafe Javas Kampala Rd', date: '2026-12-22' },
  ],
  [
    "Y'ello. You have withdrawn UGX 100,000 from agent 256771111111 - KATO ENTERPRISES on 2026-12-18 17:00:12. Fee: UGX 3,500. Tax UGX 500. Your new balance: UGX 15,000. Transaction Id: 18273645505.",
    { kind: 'transfer', amount: 100000, fee: 4000, counterparty: 'Kato Enterprises', date: '2026-12-18' },
  ],
  [
    "Y'ello. You have bought airtime of UGX 5,000 for 256772123456. Your new balance: UGX 10,000. Transaction Id: 18273645506.",
    { kind: 'expense', amount: 5000, label: 'Airtime / data' },
  ],
  [
    "Y'ello. You have bought a 1GB data bundle for UGX 10,000. Valid for 30 days. New balance: UGX 25,000. Transaction Id: 18273645507.",
    { kind: 'expense', amount: 10000, label: 'Airtime / data' },
  ],
  [
    "Y'ello. You have paid UGX 50,000 to UMEME YAKA for meter 04212345678 on 2026-12-15 08:01:00. Token: 1234-5678-9012-3456-7890. Units: 62.3kWh. New balance: UGX 30,000. Transaction Id: 18273645508.",
    { kind: 'expense', amount: 50000, counterparty: 'Umeme Yaka', date: '2026-12-15' },
  ],
  [
    'Payment of UGX 12,500 to SHOPRITE LUGOGO was successful. Fee UGX 0. Balance UGX 52,000. TID: 18273645509. 23/12/2026 18:44',
    { kind: 'expense', amount: 12500, counterparty: 'Shoprite Lugogo', date: '2026-12-23' },
  ],
  [
    'You have received UGX 1,200,000 from ACME UGANDA LTD. Reason: December salary. Your new balance: UGX 1,250,000. ID: 18273645510. 2026-12-24 10:00',
    { kind: 'income', amount: 1200000, counterparty: 'Acme Uganda Ltd', reason: 'December salary' },
  ],
  [
    "Y'ello. You have deposited UGX 80,000 at agent 256772999999 KISEKKA SHOP on 2026-12-19. New balance: UGX 95,000. Transaction Id: 18273645511.",
    { kind: 'income', amount: 80000, label: 'Cash deposit', date: '2026-12-19' },
  ],
  [
    'Y\'ello. UGX 25,000 has been sent to you by PAUL SSEMPALA 256772000111 on 2026-12-17 20:15. Your new balance: UGX 40,000. Transaction Id: 18273645512.',
    { kind: 'income', amount: 25000, counterparty: 'Paul Ssempala', date: '2026-12-17' },
  ],

  // ---------- Airtel Money ----------
  [
    'RECEIVED. TID 98765432101. UGX 30,000 from PETER OKELLO, 0752123456. Bal UGX 45,000. 21-12-2026 10:22',
    { kind: 'income', amount: 30000, counterparty: 'Peter Okello', date: '2026-12-21', ref: '98765432101' },
  ],
  [
    'SENT.TID 98765432102. UGX 10,000 to SARAH NAMULI 0754123456. Fee UGX 500. Bal UGX 34,500. Date 22-December-2026 11:05.',
    { kind: 'expense', amount: 10000, fee: 500, counterparty: 'Sarah Namuli', date: '2026-12-22' },
  ],
  [
    'PAID.TID 98765432103. UGX 15,000 to QUALITY SUPERMARKET Charge UGX 0. Bal UGX 19,500. 23/12/2026 18:44.',
    { kind: 'expense', amount: 15000, counterparty: 'Quality Supermarket', date: '2026-12-23' },
  ],
  [
    'Withdrawn. TID 98765432104. UGX 50,000. Agent ID: 123456 NANSANA MOBILE AGENT. Fee UGX 2,500. Bal UGX 1,000. 20/12/2026 16:00',
    { kind: 'transfer', amount: 50000, fee: 2500, date: '2026-12-20' },
  ],
  [
    'You have bought airtime of UGX 2,000 for 0752123456. TID 98765432105. Bal UGX 8,000.',
    { kind: 'expense', amount: 2000, label: 'Airtime / data' },
  ],
  [
    'Dear Customer, you have received UGX 7,000 from 0701555666 MARY AKELLO. Bal UGX 15,000. TID 98765432106',
    { kind: 'income', amount: 7000, counterparty: 'Mary Akello' },
  ],

  // ---------- Banks ----------
  [
    'Your account 9030******123 has been debited with UGX 250,000.00 on 20-DEC-26. Desc: POS PURCHASE CARREFOUR OASIS MALL. Avail bal UGX 1,200,000.00',
    { kind: 'expense', amount: 250000, counterparty: 'Carrefour Oasis Mall', date: '2026-12-20' },
  ],
  [
    'Dear Customer, A/C ****4567 credited with UGX 2,500,000.00 on 25/11/2026 Narration: SALARY NOV ACME LTD. Bal: UGX 2,700,000.00',
    { kind: 'income', amount: 2500000, date: '2026-11-25', reason: 'SALARY NOV ACME LTD' },
  ],
  [
    'Acct ...123: DR UGX 45,000.00 POS SHELL NAKAWA 21/12/26. Bal UGX 300,000.00',
    { kind: 'expense', amount: 45000, counterparty: 'Shell Nakawa', date: '2026-12-21' },
  ],
  [
    'Card purchase of UGX 120,000.00 at JUMIA UGANDA on 19/12/2026. Avail bal: UGX 880,000.00',
    { kind: 'expense', amount: 120000, counterparty: 'Jumia Uganda', date: '2026-12-19' },
  ],
  [
    'Acct ...123: CR UGX 300,000.00 TRF FROM DAVID KAGGWA 22/12/26. Bal UGX 600,000.00',
    { kind: 'income', amount: 300000, counterparty: 'David Kaggwa', date: '2026-12-22' },
  ],
  [
    'ATM withdrawal of UGX 200,000.00 on 18/12/2026 at STANBIC KAMPALA RD ATM. Avail bal UGX 400,000.00',
    { kind: 'transfer', amount: 200000, date: '2026-12-18' },
  ],
  [
    'Your payment of UGX 90,000 to NWSC has been received. Ref 55667788. Thank you.',
    { kind: 'expense', amount: 90000, counterparty: 'NWSC' },
  ],
  [
    'UGX 60,000.00 debited from A/C xx789 for DSTV on 01/12/2026. Avail Bal UGX 500,000.00',
    { kind: 'expense', amount: 60000, counterparty: 'DSTV', date: '2026-12-01' },
  ],

  // ---------- not transactions ----------
  ['Your MoMo PIN verification code is 482913. Do not share it with anyone.', { kind: 'skip', label: 'Code / OTP' }],
  ["Y'ello. Your mobile money balance is UGX 45,000.", { kind: 'skip', label: 'Balance check' }],
  ['Transaction failed. You have insufficient funds to send UGX 50,000.', { kind: 'skip', label: 'Failed transaction' }],
  ['Dial *165# and WIN up to UGX 1,000,000 this festive season! Ts&Cs apply.', { kind: 'skip', label: 'Promotion' }],
  ['Get 2GB for only UGX 5,000. Dial *175# now. Offer valid till Sunday.', { kind: 'skip', label: 'Promotion' }],
]

for (const [text, want] of CASES) {
  test(text.slice(0, 70), () => {
    const got = parseSmsMessage(text, TODAY)
    for (const [key, value] of Object.entries(want)) {
      const actual = key === 'counterparty' || key === 'reason' ? String(got[key] || '').toLowerCase() : got[key]
      const expected = key === 'counterparty' || key === 'reason' ? String(value).toLowerCase() : value
      assert.equal(actual, expected, `${key}: got ${JSON.stringify(got[key])}, want ${JSON.stringify(value)}`)
    }
  })
}

test('descriptions read cleanly', () => {
  const describe = (t) => describeSmsTx(parseSmsMessage(t, TODAY))
  assert.equal(describe(CASES[0][0]), 'From John Mukasa · rent share · Ref 18273645501')
  assert.equal(describe(CASES[3][0]), 'Cafe Javas Kampala Rd · Ref 18273645504')
  assert.equal(describe(CASES[6][0]), 'Airtime / data · Ref 18273645507')
  assert.equal(describe(CASES[7][0]), 'Umeme Yaka · Ref 18273645508')
  assert.equal(describe(CASES[10][0]), 'Cash deposit · Kisekka Shop · Ref 18273645511')
  assert.equal(describe(CASES[18][0]), 'Carrefour Oasis Mall')
  assert.equal(describe(CASES[24][0]), 'NWSC · Ref 55667788')
})

test('splits a paste of several messages with no blank lines between them', () => {
  const paste = [
    "Y'ello. You have received UGX 50,000 from JOHN MUKASA (256772123456) on 2026-12-20 14:32:10. Your new balance:UGX 120,500.",
    "Y'ello. You have sent UGX 20,000 to JANE NAKATO 256701234567 on 2026-12-21. Fee:UGX 500. Your new balance:UGX 99,900.",
    'RECEIVED. TID 98765432101. UGX 30,000 from PETER OKELLO, 0752123456. Bal UGX 45,000. 21-12-2026 10:22',
    'SENT.TID 98765432102. UGX 10,000 to SARAH NAMULI 0754123456. Fee UGX 500. Bal UGX 34,500.',
  ].join('\n')
  assert.equal(splitSmsMessages(paste).length, 4)
})

test('a message copied with line breaks inside stays one message', () => {
  const paste = "Y'ello. You have sent UGX 20,000\nto JANE NAKATO 256701234567\non 2026-12-21. Fee:UGX 500.\nYour new balance:UGX 99,900."
  assert.equal(splitSmsMessages(paste).length, 1)
})

test('the same message pasted twice is marked duplicate', () => {
  const one = 'RECEIVED. TID 98765432101. UGX 30,000 from PETER OKELLO, 0752123456. Bal UGX 45,000. 21-12-2026 10:22'
  const out = parseSmsMessages(`${one}\n\n${one}`, TODAY)
  assert.equal(out[1].label, 'Duplicate')
})
