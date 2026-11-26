// Deletes orphaned receipt / insurance files: files of deleted accounts, and
// files no record points to after a 1-day grace period.
// Meant to run on a schedule (Supabase Cron). Not callable by app users:
// requires the x-cleanup-secret header to match the CLEANUP_SECRET secret.
//
// POST body (optional): { "dryRun": true } lists what would be deleted.

import { serve } from 'https://deno.land/std@0.224.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

const BATCH = 1000
const MAX_ROUNDS = 10
const REMOVE_CHUNK = 100

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

serve(async (req) => {
  const secret = Deno.env.get('CLEANUP_SECRET') ?? ''
  const given = req.headers.get('x-cleanup-secret') ?? ''
  if (secret.length < 32 || !safeEqual(given, secret)) {
    return json(401, { error: 'Unauthorized' })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceKey) return json(500, { error: 'Service credentials missing.' })

  let dryRun = false
  try {
    dryRun = Boolean((await req.json())?.dryRun)
  } catch {
    // no body → real run
  }

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } })
  const removed: Record<string, number> = { owner_deleted: 0, unreferenced: 0 }
  const failures: string[] = []
  const preview: { bucket_id: string; name: string; reason: string }[] = []

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const { data: orphans, error } = await admin.rpc('find_orphaned_storage_files', { p_limit: BATCH })
    if (error) return json(500, { error: error.message, removed, failures })
    if (!orphans?.length) break

    if (dryRun) {
      preview.push(...orphans)
      break
    }

    const byBucket = new Map<string, typeof orphans>()
    for (const o of orphans) byBucket.set(o.bucket_id, [...(byBucket.get(o.bucket_id) ?? []), o])

    let progress = 0
    for (const [bucket, files] of byBucket) {
      for (let i = 0; i < files.length; i += REMOVE_CHUNK) {
        const chunk = files.slice(i, i + REMOVE_CHUNK)
        const { data: gone, error: rmError } = await admin.storage.from(bucket).remove(chunk.map((f) => f.name))
        if (rmError) {
          failures.push(`${bucket}: ${rmError.message}`)
          continue
        }
        const goneNames = new Set((gone ?? []).map((g) => g.name))
        for (const f of chunk) {
          if (goneNames.has(f.name)) {
            removed[f.reason] = (removed[f.reason] ?? 0) + 1
            progress++
          }
        }
      }
    }
    // Stop if nothing could be removed this round, to avoid looping on the same files.
    if (progress === 0) break
  }

  return json(failures.length ? 207 : 200, dryRun ? { dryRun, wouldRemove: preview } : { removed, failures })
})
