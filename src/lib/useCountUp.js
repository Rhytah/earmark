import { useEffect, useRef, useState } from 'react'

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/**
 * Animates a number from its previous value to `target` (ease-out).
 * Jumps straight to the target when the user prefers reduced motion.
 */
export function useCountUp(target, duration = 900) {
  const [value, setValue] = useState(target)
  const fromRef = useRef(0)

  useEffect(() => {
    const to = Number(target) || 0
    const from = fromRef.current
    fromRef.current = to
    if (prefersReducedMotion() || from === to) {
      const id = requestAnimationFrame(() => setValue(to))
      return () => cancelAnimationFrame(id)
    }
    let raf
    const start = performance.now()
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - t, 3)
      setValue(Math.round(from + (to - from) * eased))
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, duration])

  return value
}
