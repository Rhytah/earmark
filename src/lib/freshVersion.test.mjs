import test from 'node:test'
import assert from 'node:assert/strict'
import { shouldReload } from './freshVersion.js'

test('reloads once for a missing page file, never in a loop or offline', () => {
  const now = 1_000_000
  assert.equal(shouldReload(now, null, true), true)
  assert.equal(shouldReload(now, now - 5_000, true), false)
  assert.equal(shouldReload(now, now - 120_000, true), true)
  assert.equal(shouldReload(now, null, false), false)
})
