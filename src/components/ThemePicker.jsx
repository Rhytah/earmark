import { Check, Moon, Sun } from 'lucide-react'
import { useTheme } from '../context/themeContext'
import { PALETTES } from '../lib/themes'
import { Card, SectionTitle } from './UI'

/** Light/dark switch plus colour palettes, previewed in the current mode. */
export default function ThemePicker() {
  const { mode, palette, setMode, setPalette } = useTheme()
  return (
    <Card className="theme-picker">
      <SectionTitle>Appearance</SectionTitle>

      <div className="theme-mode" role="radiogroup" aria-label="Light or dark">
        {[
          ['light', 'Light', Sun],
          ['dark', 'Dark', Moon],
        ].map(([id, label, icon]) => {
          const Icon = icon
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={mode === id}
              className={mode === id ? 'active' : ''}
              onClick={() => setMode(id)}
            >
              <Icon size={16} /> {label}
            </button>
          )
        })}
      </div>

      <p className="theme-picker-hint">Colour theme — saved on this device.</p>
      <div className="theme-palettes" role="radiogroup" aria-label="Colour theme">
        {PALETTES.map((p) => {
          const [bg, card, accent] = p.preview[mode]
          const active = palette === p.id
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={active}
              className={active ? 'theme-palette active' : 'theme-palette'}
              style={{ '--pv-bg': bg, '--pv-card': card, '--pv-accent': accent }}
              onClick={() => setPalette(p.id)}
            >
              <span className="theme-palette-preview" aria-hidden>
                <span className="theme-palette-card">
                  <span className="theme-palette-line" />
                  <span className="theme-palette-bar" />
                </span>
                <span className="theme-palette-dot" />
                {active && (
                  <span className="theme-palette-check">
                    <Check size={12} strokeWidth={3} />
                  </span>
                )}
              </span>
              <span className="theme-palette-name">
                <span aria-hidden>{p.emoji}</span> {p.name}
              </span>
            </button>
          )
        })}
      </div>
    </Card>
  )
}
