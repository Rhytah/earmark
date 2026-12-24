import test from 'node:test'
import assert from 'node:assert/strict'
import { pruneFlags } from './userFlags.js'

test('the account copy keeps only the newest marks', () => {
  const flags = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`k${i}`, i]))
  const kept = pruneFlags(flags, 3)
  assert.deepEqual(Object.keys(kept).sort(), ['k7', 'k8', 'k9'])
  assert.equal(pruneFlags({ a: 1 }, 3).a, 1)
})
