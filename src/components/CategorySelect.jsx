import { useState } from 'react'
import NewCategorySheet from './NewCategorySheet'

const ADD_NEW = '__add_new_category__'

/**
 * Category picker whose last option adds a category that isn't there yet.
 * `spaceId` is where the entry will be saved (null = personal): the new category joins that budget.
 */
export default function CategorySelect({ value, onChange, categories, spaceId = null, ...props }) {
  const [adding, setAdding] = useState(false)
  // Keep the current value visible even if it isn't in this budget.
  const options = !value || categories.includes(value) ? categories : [value, ...categories]

  return (
    <>
      <select
        {...props}
        value={value}
        onChange={(e) => (e.target.value === ADD_NEW ? setAdding(true) : onChange(e.target.value))}
      >
        {/* Without this, a browser shows "Add a new category" as already picked, so tapping it does nothing. */}
        {!value && <option value="">Choose a category</option>}
        {options.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
        <option value={ADD_NEW}>+ Add a new category…</option>
      </select>
      {adding && (
        <NewCategorySheet
          spaceId={spaceId}
          onAdded={(name) => {
            setAdding(false)
            onChange(name)
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  )
}
