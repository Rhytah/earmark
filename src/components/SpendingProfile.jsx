import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { fmt } from '../lib/constants'
import { Card, SectionTitle } from './UI'

const CONFIDENCE_COLOR = {
  high: 'var(--green)',
  medium: 'var(--amber)',
  low: 'var(--muted)',
}

export default function SpendingProfile({ profile, compact = false }) {
  if (!profile) return null

  if (!profile.hasData) {
    return (
      <Card style={{ marginBottom: compact ? 0 : '1.5rem' }}>
        <SectionTitle>Spending habits</SectionTitle>
        <p style={{ fontSize: 13, color: 'var(--muted)', margin: 0, lineHeight: 1.5 }}>{profile.insights[0]}</p>
        {profile.tips?.[0] && (
          <p style={{ fontSize: 12, color: 'var(--accent)', marginTop: 8, marginBottom: 0 }}>{profile.tips[0].text}</p>
        )}
      </Card>
    )
  }

  const { archetype, confidence, metrics, categoryShares, weekdayPattern, paymentMix, topMerchants, tips, dataQuality, insights, budgetAdherence } = profile
  const maxWeekday = Math.max(...weekdayPattern.map((d) => d.amount), 1)

  const split = [
    { label: 'Needs', share: metrics.needsShare, color: 'var(--teal)' },
    { label: 'Wants', share: metrics.wantsShare, color: 'var(--amber)' },
    { label: 'Savings', share: metrics.savingsShare, color: 'var(--green)' },
  ]

  if (compact) {
    return (
      <Card style={{ marginBottom: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 10 }}>
          <div>
            <SectionTitle style={{ marginBottom: 4 }}>Spending profile</SectionTitle>
            <div style={{ fontWeight: 800, fontSize: 16 }}>{archetype.label}</div>
          </div>
          <span className="spending-profile-confidence" style={{ color: CONFIDENCE_COLOR[confidence.level] }}>
            {confidence.label}
          </span>
        </div>
        <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 10px', lineHeight: 1.5 }}>
          {insights[1] || archetype.summary}
        </p>
        {tips[0] && (
          <p style={{ fontSize: 12, color: 'var(--amber)', margin: '0 0 12px', lineHeight: 1.45 }}>{tips[0].text}</p>
        )}
        <Link to="/profile" className="spending-profile-link">
          Full profile & trends <ChevronRight size={14} />
        </Link>
      </Card>
    )
  }

  return (
    <Card style={{ marginBottom: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <SectionTitle style={{ marginBottom: 0 }}>Spending habits profile</SectionTitle>
        <span className="spending-profile-confidence" style={{ color: CONFIDENCE_COLOR[confidence.level] }}>
          {confidence.label}
        </span>
      </div>
      <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 14, lineHeight: 1.5 }}>
        {expensesSummary(metrics)} · {metrics.mappedShare}% mapped to budget
      </p>

      <div className="spending-profile-hero">
        <div>
          <div className="spending-profile-label">{archetype.label}</div>
          <p className="spending-profile-summary">{archetype.summary}</p>
        </div>
        <div className="spending-profile-stats">
          <div>
            <span className="spending-profile-stat-value">{metrics.adherenceScore ?? '—'}{metrics.adherenceScore != null ? '%' : ''}</span>
            <span className="spending-profile-stat-label">budget on-track</span>
          </div>
          <div>
            <span className="spending-profile-stat-value">{metrics.savingsRate != null ? `${metrics.savingsRate}%` : '—'}</span>
            <span className="spending-profile-stat-label">income retained</span>
          </div>
          <div>
            <span className="spending-profile-stat-value">{metrics.transactionsPerMonth}</span>
            <span className="spending-profile-stat-label">expenses / mo</span>
          </div>
        </div>
      </div>

      {dataQuality.length > 0 && (
        <ul className="spending-profile-quality">
          {dataQuality.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      )}

      {tips.length > 0 && (
        <div className="spending-profile-tips">
          <div className="spending-profile-panel-title">Suggested actions</div>
          <ul>
            {tips.map((tip) => (
              <li key={tip.text}>{tip.text}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="spending-profile-grid">
        <div className="spending-profile-panel">
          <div className="spending-profile-panel-title">Needs / wants / savings</div>
          <div className="spending-profile-split" aria-hidden="true">
            {split.filter((part) => part.share > 0).map((part) => (
              <div key={part.label} style={{ flexGrow: part.share, background: part.color }} />
            ))}
          </div>
          <ul className="spending-profile-split-legend">
            {split.map((part) => (
              <li key={part.label}>
                <span className="breakdown-row-dot" style={{ background: part.color }} />
                {part.label} <strong>{part.share}%</strong>
              </li>
            ))}
          </ul>
        </div>

        <div className="spending-profile-panel">
          <div className="spending-profile-panel-title">Busiest days</div>
          <div className="spending-profile-weekdays">
            {weekdayPattern.map((d) => (
              <div key={d.day} className="spending-profile-weekday">
                <div
                  className="spending-profile-weekday-bar"
                  style={{ height: `${Math.max(8, (d.amount / maxWeekday) * 100)}%` }}
                  title={`UGX ${fmt(d.amount)}`}
                />
                <span>{d.day}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {budgetAdherence.length > 0 && (
        <div className="spending-profile-section">
          <div className="spending-profile-panel-title">Budget adherence</div>
          <div className="spending-profile-list">
            {budgetAdherence.map((row) => (
              <div key={row.category} className="spending-profile-list-row">
                <span className="breakdown-row-dot" style={{ background: row.color || 'var(--muted)' }} />
                <span className="spending-profile-list-name">{row.category}</span>
                <span className="spending-profile-list-end">
                  <span className="spending-profile-list-amount">
                    UGX {fmt(row.monthlyAvg)} / {fmt(row.budgetAmount)}
                  </span>
                  <span
                    className="spending-profile-list-status"
                    style={{
                      color: row.status === 'over' ? 'var(--red)' : row.status === 'under' ? 'var(--green)' : 'var(--muted)',
                    }}
                  >
                    {row.status === 'over' ? 'Over' : row.status === 'under' ? 'Under' : 'On track'}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {categoryShares.length > 0 && (
        <div className="spending-profile-section">
          <div className="spending-profile-panel-title">Category mix</div>
          <div className="spending-profile-list">
            {categoryShares.map((c) => (
              <div key={c.category} className="spending-profile-list-row">
                <span className="breakdown-row-dot" style={{ background: c.color || 'var(--muted)' }} />
                <span className="spending-profile-list-name">
                  {c.category}
                  {!c.mapped && <span style={{ color: 'var(--amber)', fontSize: 11, marginLeft: 6 }}>unmapped</span>}
                </span>
                <span className="spending-profile-list-amount">
                  {c.pct}% <strong>UGX {fmt(c.amount)}</strong>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {(paymentMix.length > 0 || topMerchants.length > 0) && (
        <div className="spending-profile-grid spending-profile-section">
          {paymentMix.length > 0 && (
            <div className="spending-profile-panel">
              <div className="spending-profile-panel-title">Payment methods</div>
              {paymentMix.map((p) => (
                <div key={p.method} className="spending-profile-row">
                  <span>{p.method}</span>
                  <span>{p.pct}% · UGX {fmt(p.amount)}</span>
                </div>
              ))}
            </div>
          )}
          {topMerchants.length > 0 && (
            <div className="spending-profile-panel">
              <div className="spending-profile-panel-title">Top merchants</div>
              {topMerchants.map((m) => (
                <div key={m.name} className="spending-profile-row">
                  <span>{m.name}</span>
                  <span>{m.count}× · UGX {fmt(m.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {insights.length > 0 && (
        <ul className="spending-profile-insights">
          {insights.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function expensesSummary(metrics) {
  return `${metrics.monthCount} month${metrics.monthCount === 1 ? '' : 's'} · avg UGX ${fmt(metrics.avgMonthlySpend)}/mo`
}
