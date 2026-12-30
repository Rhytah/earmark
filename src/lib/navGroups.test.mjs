import test from 'node:test'
import assert from 'node:assert/strict'
import { groupOf } from './navGroups.js'

test('pages map to their tab', () => {
  assert.equal(groupOf('/expenses'), 'money')
  assert.equal(groupOf('/bills'), 'money')
  assert.equal(groupOf('/income'), 'money')
  assert.equal(groupOf('/investments'), 'plan')
  assert.equal(groupOf('/goals'), 'plan')
  assert.equal(groupOf('/budget'), 'plan')
  assert.equal(groupOf('/shopping'), 'plan')
  assert.equal(groupOf('/trackers'), 'plan')
  assert.equal(groupOf('/trackers/gym'), 'plan')
  assert.equal(groupOf('/reports'), 'more')
  assert.equal(groupOf('/settings'), 'more')
  assert.equal(groupOf('/'), null)
  assert.equal(groupOf('/expensesx'), null)
})
