import { useState } from 'react'
import { Download } from 'lucide-react'
import { api, downloadFile, useLoad } from '@/services/api'
import { Async, Empty, Notice, PageHeader } from '@/components/ui'
import { cn } from '@/lib/format'

const title = (t: string) => t.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase())
const head = (k: string) => k.replace(/_/g, ' ')
const fmt = (v: unknown) => (v == null ? '—' : typeof v === 'number' ? v.toLocaleString('en-IN') : String(v))

export default function Reports() {
  const types = useLoad(() => api.reportTypes(), [])
  const [type, setType] = useState<string | null>(null)
  const active = type ?? types.data?.[0] ?? null
  const rep = useLoad(() => (active ? api.report(active) : Promise.resolve(null)), [active])
  const cols = rep.data?.[0] ? Object.keys(rep.data[0]) : []

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader title="Reports" subtitle="Live summaries computed from the database. Rejected quotations are excluded."
        actions={active && <button className="btn-primary" onClick={() => void downloadFile(`/api/reports/${active}?format=csv`, `${active}.csv`)}><Download size={16} /> Export CSV</button>} />
      <Notice tone="info">Reports export as CSV, which opens in Excel. Native Excel and PDF exports are not available yet.</Notice>
      <Async loading={types.loading} error={types.error}>
        <div className="flex flex-wrap gap-2">
          {[...(types.data ?? [])].sort().map(t => (
            <button key={t} onClick={() => setType(t)}
              className={cn('rounded-full border px-3 py-1.5 text-sm', active === t ? 'border-brand bg-brand text-white' : 'border-line text-soft hover:border-brand hover:text-brand-deep')}>{title(t)}</button>
          ))}
        </div>
      </Async>
      {active && <Async loading={rep.loading} error={rep.error}>
        {rep.data && (!rep.data.length ? <Empty>No data for this report yet.</Empty> : (
          <>
          <ul className="space-y-3 md:hidden">
            {rep.data.map((r, i) => (
              <li key={i} className="card grid grid-cols-2 gap-x-4 gap-y-2 p-4">
                {cols.map(c => <div key={c} className="min-w-0"><div className="label !mb-0.5">{head(c)}</div><div className="break-words text-sm text-ink">{fmt(r[c])}</div></div>)}
              </li>
            ))}
          </ul>
          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full min-w-[560px]">
              <thead className="border-b border-line"><tr>{cols.map(c => <th key={c} className="th">{head(c)}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {rep.data.map((r, i) => <tr key={i} className="hover:bg-hover">{cols.map(c => <td key={c} className="td">{fmt(r[c])}</td>)}</tr>)}
              </tbody>
            </table>
          </div>
          </>
        ))}
      </Async>}
    </div>
  )
}
