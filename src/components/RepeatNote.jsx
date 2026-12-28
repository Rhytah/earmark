import { repeatText } from '../lib/repeats'

/** Shown in a form when what's being added looks like it's already in Earmark. */
export default function RepeatNote({ entry, question = 'Adding it again would count it twice.', children }) {
  if (!entry) return null
  return (
    <div className="item-ask" role="alert">
      <p><strong>Already added?</strong> {repeatText(entry)} {question}</p>
      {children && <div>{children}</div>}
    </div>
  )
}
