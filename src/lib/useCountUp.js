import { useEffect, useRef, useState } from 'react'

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/**
 * Animates a number from its previous value to `target` (ease-out).
 * Jumps straight to the target when the user prefers reduced motion.
 */
export function useCountUp(target, duration = 1400) {
  // Start at 0 (the animation's first frame) so the final number never flashes first.
  const [value, setValue] = useState(() => (prefersReducedMotion() ? target : 0))
  const fromRef = useRef(0)

  useEffect(() => {
    const to = Number(target) || 0
    // fromRef holds the value last shown, so an interrupted run (or StrictMode's
    // double effect) picks up where it was instead of jumping to the end.
    const from = fromRef.current
    if (prefersReducedMotion() || from === to) {
      fromRef.current = to
      const id = requestAnimationFrame(() => setValue(to))
      return () => cancelAnimationFrame(id)
    }
    let raf
    const start = performance.now()
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - t, 3)
      const next = Math.round(from + (to - from) * eased)
      fromRef.current = next
      setValue(next)
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, duration])

  return value
}
