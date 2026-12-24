import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { categoryHint } from './receiptFromText'
import { itemKey, splitDescription } from './spendingInsights'

/**
 * Suggest a category from what was bought.
 *  1. How you filed the same item before (your own habit wins).
 *  2. Keywords: "sugar" → Groceries, "petrol" → Transport, "Java House" → Dining.
 */

let memoryPromise = null

/** item key → { category: count }, from your recent expenses. Loaded once per session. */
function loadMemory() {
  if (!memoryPromise) {
    memoryPromise = supabase
      .from('expenses')
      .select('description, category')
      .order('created_at', { ascending: false })
      .limit(1500)
      .then(({ data, error }) => {
        if (error) throw error
        const memory = new Map()
        for (const row of data || []) {
          if (!row.category) continue
          // "Sugar · Shoprite" files under "sugar"; "Jane Nakato · lunch · Ref 123" (from an SMS) under "jane nakato".
          const first = String(row.description || '').split(' · ')[0].replace(/^From\s+/i, '')
          const keys = new Set([itemKey(splitDescription(row.description).item), itemKey(first)])
          for (const key of keys) {
            if (!key) continue
            const counts = memory.get(key) || {}
            counts[row.category] = (counts[row.category] || 0) + 1
            memory.set(key, counts)
          }
        }
        return memory
      })
      .catch(() => {
        memoryPromise = null // try again next time
        return new Map()
      })
  }
  return memoryPromise
}

/** Forget cached habits, e.g. after saving expenses, so new choices are learned. */
export function refreshCategoryMemory() {
  memoryPromise = null
}

export function useCategoryMemory() {
  const [memory, setMemory] = useState(null)
  useEffect(() => {
    let live = true
    void loadMemory().then((m) => live && setMemory(m))
    return () => {
      live = false
    }
  }, [])
  return memory
}

/**
 * @returns {{ category: string, reason: 'history' | 'keyword' } | null}
 */
export function suggestCategory(text, { categories = [], memory = null } = {}) {
  const { item, shop } = splitDescription(text)
  const key = itemKey(item)
  if (!key || key.length < 3) return null

  const counts = memory?.get(key)
  if (counts) {
    const best = Object.entries(counts)
      .filter(([cat]) => categories.includes(cat))
      .sort((a, b) => b[1] - a[1])[0]
    if (best) return { category: best[0], reason: 'history' }
  }

  const hinted = categoryHint(item, categories) || categoryHint(shop, categories)
  return hinted ? { category: hinted, reason: 'keyword' } : null
}
