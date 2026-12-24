import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inviteTokenFromUrl } from './inviteLinks.js'

const token = 'a'.repeat(32) + 'b'.repeat(32)

test('invite links in every form', () => {
  assert.equal(inviteTokenFromUrl(`https://earmarkphi.vercel.app/invite/${token}`), token)
  assert.equal(inviteTokenFromUrl(`https://earmarkphi.vercel.app/?invite=${token}`), token)
  assert.equal(inviteTokenFromUrl(`earmark://invite/${token}`), token)
})

test('anything else is ignored', () => {
  assert.equal(inviteTokenFromUrl('earmark://sms?text=hello'), null)
  assert.equal(inviteTokenFromUrl('https://earmarkphi.vercel.app/invite/not-a-token'), null)
  assert.equal(inviteTokenFromUrl('https://earmarkphi.vercel.app/expenses'), null)
  assert.equal(inviteTokenFromUrl('not a url'), null)
})
