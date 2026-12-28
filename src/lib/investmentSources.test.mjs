import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { EMERGENCY_SOURCE } from './setAside.js'

// The database refuses any investment entry whose source isn't in this rule.
test('the database accepts every source investment entries are saved with', () => {
  const dir = new URL('../../supabase/migrations/', import.meta.url)
  const rules = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .flatMap((f) => [
      ...readFileSync(new URL(f, dir), 'utf8').matchAll(/investment_transactions_source_known'?,?[^;]*?source in \(([^)]*)\)/g),
    ])
  assert.ok(rules.length, 'no source rule found in the migrations')
  const allowed = [...rules.at(-1)[1].matchAll(/'([^']+)'/g)].map((m) => m[1])
  for (const source of ['manual', 'statement_upload', EMERGENCY_SOURCE]) {
    assert.ok(allowed.includes(source), `'${source}' is missing from the latest rule: ${allowed}`)
  }
})
