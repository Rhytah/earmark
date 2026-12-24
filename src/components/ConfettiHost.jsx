import { useEffect, useState } from 'react'
import { currentAccent } from '../lib/themes'

const COLORS = ['#3dd68c', '#ffb84d', '#ff7b7b', '#b8a0ff', '#4cc9f0']
const SHAPES = ['square', 'circle', 'strip']

function makePieces(count = 70) {
  // Lead with the theme's accent so the burst matches the palette.
  const colors = [currentAccent(), ...COLORS]
  return Array.from({ length: count }, (_, i) => ({
    id: `${Date.now()}-${i}`,
    left: Math.random() * 100,
    delay: Math.random() * 0.25,
    duration: 1.6 + Math.random() * 1.2,
    drift: (Math.random() - 0.5) * 220,
    spin: (Math.random() - 0.5) * 1080,
    color: colors[i % colors.length],
    shape: SHAPES[i % SHAPES.length],
    size: 6 + Math.random() * 6,
  }))
}

/** Listens for celebrate() and drops a short burst of CSS confetti over the page. */
export default function ConfettiHost() {
  const [pieces, setPieces] = useState([])

  useEffect(() => {
    let timer
    const onCelebrate = () => {
      setPieces(makePieces())
      clearTimeout(timer)
      timer = setTimeout(() => setPieces([]), 3200)
    }
    window.addEventListener('earmark:celebrate', onCelebrate)
    return () => {
      window.removeEventListener('earmark:celebrate', onCelebrate)
      clearTimeout(timer)
    }
  }, [])

  if (!pieces.length) return null
  return (
    <div className="confetti" aria-hidden>
      {pieces.map((p) => (
        <span
          key={p.id}
          className={`confetti-piece confetti-${p.shape}`}
          style={{
            left: `${p.left}%`,
            width: p.shape === 'strip' ? p.size / 2.5 : p.size,
            height: p.shape === 'strip' ? p.size * 1.8 : p.size,
            background: p.color,
            animationDelay: `${p.delay}s`,
            animationDuration: `${p.duration}s`,
            '--drift': `${p.drift}px`,
            '--spin': `${p.spin}deg`,
          }}
        />
      ))}
    </div>
  )
}
