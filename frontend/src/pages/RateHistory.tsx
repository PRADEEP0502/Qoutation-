import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, useLoad, type RatePoint } from '@/services/api'
import { Async, Badge, Empty, PageHeader, StatusBadge } from '@/components/ui'
import { fmtDate, inr } from '@/lib/format'

const COLORS = ['#C49A3A', '#6E8FA3', '#B5651D', '#8A8A8A', '#7BA37B', '#A57BB5'] // readable on light and dark

export default function RateHistory() {
  const [params, setParams] = useSearchParams()
  const item = params.get('item') ?? ''
  const unverified = params.get('unv') === '1'
  const [text, setText] = useState(item)
  const names = useLoad(() => api.itemNames(text.trim() || undefined), [text])
  const h = useLoad(() => (item ? api.rateHistory(item, undefined, unverified) : Promise.resolve(null)), [item, unverified])

  const choose = (v: string) => { const p = new URLSearchParams(params); if (v) p.set('item', v); else p.delete('item'); setParams(p) }
  const d = h.data
  const priced = (d?.points ?? []).filter((p): p is RatePoint & { rate: number; date: string } => p.rate != null && !!p.date)
  const suppliers = [...new Set(priced.map(p => p.supplier ?? 'Unknown'))]
  const s = d?.stats

  const W = 720, H = 260, P = { l: 70, r: 16, t: 16, b: 32 }
  const times = priced.map(p => new Date(p.date).getTime())
  const t0 = Math.min(...times), t1 = Math.max(...times)
  const vLo = priced.length ? Math.min(...priced.map(p => p.rate)) * 0.95 : 0
  const vHi = priced.length ? Math.max(...priced.map(p => p.rate)) * 1.05 : 1
  const x = (t: number) => P.l + ((t - t0) / (t1 - t0 || 1)) * (W - P.l - P.r)
  const y = (v: number) => H - P.b - ((v - vLo) / (vHi - vLo || 1)) * (H - P.t - P.b)

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader title="Rate History" subtitle="Per-unit price across all quotations for a machine or material." />
      <div className="flex flex-wrap items-center gap-3">
        <input className="input max-w-sm" placeholder="Type to find an item, e.g. hydraulic press" value={text} onChange={e => setText(e.target.value)} list="item-names" />
        <datalist id="item-names">{(names.data ?? []).map(n => <option key={n} value={n} />)}</datalist>
        <button className="btn-primary" disabled={!text.trim()} onClick={() => choose(text.trim())}>Show history</button>
        <label className="flex items-center gap-2 text-sm text-soft">
          <input type="checkbox" checked={unverified} onChange={e => { const p = new URLSearchParams(params); if (e.target.checked) p.set('unv', '1'); else p.delete('unv'); setParams(p) }} /> Include unverified drafts
        </label>
      </div>

      {!item && <Empty>Choose an item to see its rate history.</Empty>}
      {item && <Async loading={h.loading} error={h.error}>
        {d && (!d.points.length ? <Empty>No {unverified ? '' : 'verified '}quotations found for “{item}”.</Empty> : (<>
          {d.warnings.length > 0 && <div className="rounded-lg border border-amber-400/30 bg-amber-400/5 px-4 py-3 text-sm text-amber-800"><ul className="list-disc pl-5">{d.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></div>}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
            <Stat label="Lowest" tone="ok" value={inr(s?.lowest)} />
            <Stat label="Highest" tone="bad" value={inr(s?.highest)} />
            <Stat label="Average" value={inr(s?.average)} />
            <Stat label="Latest vs prev." value={inr(s?.current)}
              sub={s?.percentChange != null ? `${s.percentChange > 0 ? '▲' : s.percentChange < 0 ? '▼' : ''} ${Math.abs(s.percentChange).toFixed(1)}% vs ${inr(s.previous)}` : 'No earlier quotation to compare'} />
          </div>

          <section className="card p-5">
            <h2 className="mb-3 font-semibold text-ink">Price over time (per unit)</h2>
            {priced.length < 2 ? <p className="text-sm text-mute">At least two dated, priced quotations are needed to draw a trend.</p> : (
              <>
                <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Price history chart">
                  {[0, 0.25, 0.5, 0.75, 1].map(f => {
                    const v = vLo + (vHi - vLo) * f
                    return <g key={f}><line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} className="stroke-line" />
                      <text x={P.l - 8} y={y(v)} textAnchor="end" dominantBaseline="central" fontSize="11" className="fill-mute">{inr(Math.round(v))}</text></g>
                  })}
                  {[t0, (t0 + t1) / 2, t1].map((t, i) => (
                    <text key={i} x={x(t)} y={H - 10} textAnchor={i === 0 ? 'start' : i === 2 ? 'end' : 'middle'} fontSize="11" className="fill-mute">
                      {new Date(t).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' })}</text>
                  ))}
                  {suppliers.map((sup, i) => {
                    const pts = priced.filter(p => (p.supplier ?? 'Unknown') === sup).sort((a, b) => a.date.localeCompare(b.date))
                    const c = COLORS[i % COLORS.length]
                    return <g key={sup}>
                      <polyline fill="none" stroke={c} strokeWidth="2" points={pts.map(p => `${x(new Date(p.date).getTime())},${y(p.rate)}`).join(' ')} />
                      {pts.map(p => <circle key={p.quotationId + p.date} cx={x(new Date(p.date).getTime())} cy={y(p.rate)} r="4" fill={c}><title>{`${sup} · ${fmtDate(p.date)} · ${inr(p.rate)}`}</title></circle>)}
                    </g>
                  })}
                </svg>
                <div className="mt-2 flex flex-wrap gap-4 text-xs text-soft">
                  {suppliers.map((sup, i) => <span key={sup} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />{sup}</span>)}
                </div>
              </>
            )}
          </section>

          <section className="md:hidden">
            <h2 className="mb-3 font-semibold text-ink">All quotations</h2>
            <ul className="space-y-3">
              {[...d.points].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')).map(p => (
                <li key={p.quotationId + (p.modelNumber ?? '') + p.rate}>
                  <Link to={`/quotations/${p.quotationId}`} className="card card-hover block p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0"><div className="font-medium text-ink">{p.supplier ?? 'Unknown supplier'}</div><div className="text-xs text-mute">{fmtDate(p.date)} · {p.bookNumber} · p.{p.pageNumber}</div></div>
                      <div className="text-right"><div className="font-semibold text-gold-deep">{inr(p.rate)}</div><div className="text-[11px] text-mute">per unit{p.derived ? ' (calc.)' : ''}</div></div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-mute">
                      {[p.capacity, p.modelNumber].filter(Boolean).join(' · ') && <span>{[p.capacity, p.modelNumber].filter(Boolean).join(' · ')}</span>}
                      <span>GST {p.gstPercent != null ? `${p.gstPercent}%` : '—'}</span><span>Total {inr(p.total)}</span>
                      {p.rate != null && s?.lowest === p.rate && <Badge tone="ok">Lowest</Badge>}{p.rate != null && s?.highest === p.rate && <Badge tone="bad">Highest</Badge>}
                      {p.status !== 'VERIFIED' && <StatusBadge status={p.status} />}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
          <section className="card hidden overflow-x-auto md:block">
            <h2 className="px-5 pt-4 font-semibold text-ink">All quotations</h2>
            <table className="mt-2 w-full min-w-[820px]">
              <thead className="border-b border-line"><tr>
                <th className="th">Date</th><th className="th">Supplier</th><th className="th">Capacity / model</th><th className="th">Rate</th><th className="th">GST</th><th className="th">Total</th><th className="th">Source</th><th className="th" />
              </tr></thead>
              <tbody className="divide-y divide-line">
                {[...d.points].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')).map(p => (
                  <tr key={p.quotationId + (p.modelNumber ?? '') + p.rate} className="hover:bg-hover">
                    <td className="td">{fmtDate(p.date)}</td><td className="td text-ink">{p.supplier ?? '—'}</td>
                    <td className="td text-soft">{[p.capacity, p.modelNumber].filter(Boolean).join(' · ') || '—'}</td>
                    <td className="td">{inr(p.rate)} {p.derived && <span title="Calculated from amount ÷ quantity, not printed on the quotation"><Badge>calc.</Badge></span>}
                      {p.rate != null && s?.lowest === p.rate && <Badge tone="ok">Lowest</Badge>} {p.rate != null && s?.highest === p.rate && <Badge tone="bad">Highest</Badge>}</td>
                    <td className="td">{p.gstPercent != null ? `${p.gstPercent}%` : '—'}</td>
                    <td className="td">{inr(p.total)}</td>
                    <td className="td text-xs text-mute">{p.bookNumber} · p.{p.pageNumber} {p.status !== 'VERIFIED' && <StatusBadge status={p.status} />}</td>
                    <td className="td text-right"><Link className="text-gold-deep hover:underline" to={`/quotations/${p.quotationId}`}>View</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>))}
      </Async>}
    </div>
  )
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'ok' | 'bad' }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-mute">{label}</div>
      <div className={`mt-1 whitespace-nowrap text-xl font-semibold sm:text-2xl ${tone === 'ok' ? 'text-gold-deep' : tone === 'bad' ? 'text-red-600' : 'text-ink'}`}>{value}</div>
      <div className="text-xs text-mute">{sub}</div>
    </div>
  )
}
