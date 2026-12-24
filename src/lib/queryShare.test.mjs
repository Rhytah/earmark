import test from 'node:test'
import assert from 'node:assert/strict'
import { forgetShared, sharedQuery } from './queryShare.js'

test('same read at the same moment hits the server once', async () => {
  let calls = 0
  const run = async () => ({ data: [++calls], error: null })
  const [a, b] = await Promise.all([sharedQuery('expenses', 'm1', run), sharedQuery('expenses', 'm1', run)])
  assert.equal(calls, 1)
  assert.deepEqual(a, b)
  await sharedQuery('expenses', 'm2', run)
  assert.equal(calls, 2)
})

test('a change clears the shared copy so the next read is fresh', async () => {
  let calls = 0
  const run = async () => ({ data: [++calls], error: null })
  await sharedQuery('income_entries', 'x', run)
  forgetShared('income_entries')
  const again = await sharedQuery('income_entries', 'x', run)
  assert.equal(calls, 2)
  assert.deepEqual(again.data, [2])
})

test('a failed read is not reused', async () => {
  let calls = 0
  const run = async () => (++calls === 1 ? { data: null, error: { message: 'offline' } } : { data: [1], error: null })
  await sharedQuery('expenses', 'fail', run)
  await new Promise((r) => setTimeout(r, 0))
  const second = await sharedQuery('expenses', 'fail', run)
  assert.equal(calls, 2)
  assert.equal(second.error, null)
})
