import { Sparkles } from 'lucide-react'

/** "Groceries — you usually file sugar there" under the category picker. */
export default function CategorySuggestion({ suggestion, current, onUse }) {
  if (!suggestion) return null
  const why = suggestion.reason === 'history' ? 'how you filed it before' : 'the item name'
  if (suggestion.category === current) {
    return (
      <span className="category-suggestion">
        <Sparkles size={12} aria-hidden /> Suggested from {why}
      </span>
    )
  }
  return (
    <button type="button" className="category-suggestion category-suggestion-btn" onClick={() => onUse(suggestion.category)}>
      <Sparkles size={12} aria-hidden /> Use {suggestion.category}? (from {why})
    </button>
  )
}
