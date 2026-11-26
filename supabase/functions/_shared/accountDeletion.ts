// Shared by delete-account (self-service) and admin-actions (admin delete).
//
// Deletes the auth user (every app table cascades from auth.users in one
// transaction), then removes their storage files. Any file that fails to
// delete is left for the scheduled storage-cleanup function ("owner_deleted").

// deno-lint-ignore no-explicit-any
type AdminClient = any

const BUCKETS = ['expense-receipts', 'insurance-docs']

export async function deleteUserAndFiles(admin: AdminClient, userId: string) {
  // List file paths first; listing doesn't depend on the user's rows.
  const paths: Record<string, string[]> = {}
  for (const bucket of BUCKETS) {
    paths[bucket] = []
    for (let offset = 0; ; offset += 1000) {
      const { data: files, error } = await admin.storage.from(bucket).list(userId, { limit: 1000, offset })
      if (error || !files?.length) break
      // deno-lint-ignore no-explicit-any
      paths[bucket].push(...files.filter((f: any) => f.id).map((f: any) => `${userId}/${f.name}`))
      if (files.length < 1000) break
    }
  }

  const { error: deleteError } = await admin.auth.admin.deleteUser(userId)
  if (deleteError) return { ok: false as const, error: deleteError.message as string }

  let filesRemoved = 0
  let filesPending = 0
  for (const bucket of BUCKETS) {
    const list = paths[bucket]
    for (let i = 0; i < list.length; i += 100) {
      const chunk = list.slice(i, i + 100)
      const { data: gone, error } = await admin.storage.from(bucket).remove(chunk)
      const n = error ? 0 : (gone?.length ?? 0)
      filesRemoved += n
      filesPending += chunk.length - n
    }
  }
  return { ok: true as const, filesRemoved, filesPending }
}
