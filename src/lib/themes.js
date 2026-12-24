/**
 * Colour palettes. Each works in light and dark mode; the colours themselves
 * live in index.css under :root[data-palette='…']. `preview` is only for the
 * picker swatches: [background, card, accent] in dark, then light.
 */
export const PALETTES = [
  { id: 'midnight', name: 'Midnight', emoji: '🌙', preview: { dark: ['#0c0c12', '#1c1c2c', '#6b93ff'], light: ['#f4f6fb', '#ffffff', '#3d6df2'] } },
  { id: 'forest', name: 'Forest', emoji: '🌿', preview: { dark: ['#07120d', '#10241a', '#9be23f'], light: ['#f1f7f2', '#ffffff', '#2e8b3a'] } },
  { id: 'sunset', name: 'Sunset', emoji: '🌅', preview: { dark: ['#140c08', '#26170f', '#ff8a4c'], light: ['#fbf5f1', '#ffffff', '#d9601c'] } },
  { id: 'lavender', name: 'Lavender', emoji: '💜', preview: { dark: ['#0d0a16', '#1c1730', '#b69cff'], light: ['#f6f3fd', '#ffffff', '#7c4ddb'] } },
  { id: 'ocean', name: 'Ocean', emoji: '🌊', preview: { dark: ['#061214', '#0f2529', '#2fd4c0'], light: ['#f0f8f8', '#ffffff', '#0b8f86'] } },
  { id: 'rose', name: 'Rose', emoji: '🌸', preview: { dark: ['#140a0e', '#27151c', '#ff7a9a'], light: ['#fcf3f5', '#ffffff', '#d6335c'] } },
]

export const DEFAULT_PALETTE = 'midnight'
const IDS = new Set(PALETTES.map((p) => p.id))

export const isPalette = (id) => IDS.has(id)

export function resolveInitialPalette() {
  try {
    const saved = localStorage.getItem('palette')
    return isPalette(saved) ? saved : DEFAULT_PALETTE
  } catch {
    return DEFAULT_PALETTE
  }
}

export function resolveInitialMode() {
  try {
    const saved = localStorage.getItem('theme')
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    // fall through to the system setting
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/** Put the mode and palette on <html>, remember them, and tint the browser/status bar. */
export function applyTheme(mode, palette) {
  const root = document.documentElement
  root.setAttribute('data-theme', mode)
  if (palette === DEFAULT_PALETTE) root.removeAttribute('data-palette')
  else root.setAttribute('data-palette', palette)
  try {
    localStorage.setItem('theme', mode)
    localStorage.setItem('palette', palette)
  } catch {
    // storage unavailable — the choice lasts for this visit
  }
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim()
  if (bg) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg)
  window.dispatchEvent(new CustomEvent('earmark:theme-changed', { detail: { mode, palette, bg } }))
}

/** The current accent colour, for things drawn outside CSS (confetti, charts). */
export function currentAccent() {
  if (typeof document === 'undefined') return '#3d6df2'
  return getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#3d6df2'
}
