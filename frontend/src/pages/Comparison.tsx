import { useState } from 'react'
import { Download } from 'lucide-react'
import { api, downloadFile, useLoad, type Quotation } from '@/services/api'
import { Async, Empty, PageHeader, StatusBadge } from '@/components/ui'
import { fmtDate, inr } from '@/lib/format'

export default function Comparison() {
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<number[]>([])
  const names = useLoad(() => api.itemNames(text.trim() || undefined), [text])
  const cands = useLoad(() => (query ? api.search({ q: query, includeUnverified: false, size: 50, sort: 'date_desc' }) : Promise.resolve(null)), [query])
  const cmp = useLoad(() => (picked.length >= 2 ? api.compare(picked) : Promise.resolve(null)), [picked.join(',')])

  const toggle = (id: number) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : p.length >= 4 ? p : [...p, id]))
  const sel = cmp.data?.quotations ?? []
  const lo = cmp.data?.lowestTotal ?? null
  const first = (q: Quotation) => q.items[0]

  const rows: [string, (q: Quotation) => string, boolean?][] = [
    ['Supplier', q => q.supplierName ?? '—'], ['Quotation no.', q => q.quotationNo ?? '—'], ['Date', q => fmtDate(q.quotationDate)],
    ['Item', q => first(q)?.itemName ?? '—'], ['Capacity / model', q => [first(q)?.capacity, first(q)?.modelNumber].filter(Boolean).join(' · ') || '—'],
    ['Specifications', q => first(q)?.specifications ?? '—'],
    ['Quantity', q => (first(q)?.quantity != null ? `${first(q)!.quantity} ${first(q)!.unit ?? ''}` : '—')],
    ['Rate', q => inr(first(q)?.unitRate)], ['Basic amount', q => inr(q.basicAmount)],
    ['GST', q => (q.gstAmount != null ? `${inr(q.gstAmount)}${q.gstPercent != null ? ` (${q.gstPercent}%)` : ''}` : '—')],
    ['Transport', q => inr(q.transportCharges)], ['Installation', q => inr(q.installationCharges)],
    ['Grand total', q => inr(q.grandTotal), true],
    ['Warranty', q => q.warranty ?? '—'], ['Delivery', q => q.deliveryPeriod ?? '—'], ['Payment', q => q.paymentTerms ?? '—'],
    ['Source', q => `${q.bookNumber} · p.${q.pageNumber}`],
  ]

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader title="Quotation Comparison" subtitle="Find an item, pick 2 to 4 verified quotations and compare them side by side." />
      <form className="flex flex-wrap gap-3" onSubmit={e => { e.preventDefault(); setQuery(text.trim()); setPicked([]) }}>
        <input className="input max-w-md" placeholder="Machine or material, e.g. hydraulic press" value={text} onChange={e => setText(e.target.value)} list="cmp-names" />
        <datalist id="cmp-names">{(names.data ?? []).map(n => <option key={n} value={n} />)}</datalist>
        <button className="btn-primary" disabled={!text.trim()}>Find quotations</button>
      </form>

      {query && <Async loading={cands.loading} error={cands.error}>
        {cands.data && (!cands.data.results.length ? <Empty>No verified quotations match “{query}”.</Empty> : (
          <div className="card divide-y divide-line">
            {cands.data.results.map(q => (
              <label key={q.id} className="flex cursor-pointer items-center gap-3 px-4 py-3 text-sm hover:bg-hover">
                <input type="checkbox" className="h-4 w-4 accent-[#E00710]" checked={picked.includes(q.id)} onChange={() => toggle(q.id)} disabled={!picked.includes(q.id) && picked.length >= 4} />
                <span className="w-28 text-mute">{fmtDate(q.quotationDate)}</span>
                <span className="flex-1 text-ink">{q.supplier ?? 'Unknown supplier'} <span className="text-mute">· {q.item ?? ''}</span></span>
                <span className="font-semibold text-ink">{inr(q.amount)}</span>
              </label>
            ))}
          </div>
        ))}
      </Async>}

      {picked.length >= 2 && <Async loading={cmp.loading} error={cmp.error}>
        {cmp.data && (
          <>
            {cmp.data.warnings.length > 0 && <div className="rounded-lg border border-amber-400/30 bg-amber-400/5 px-4 py-3 text-sm text-amber-800"><ul className="list-disc pl-5">{cmp.data.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></div>}
            <div className="flex justify-end">
              <button className="btn-ghost" onClick={() => void downloadFile(`/api/comparison/export?ids=${picked.join(',')}`, 'comparison.csv')}><Download size={16} /> Export CSV</button>
            </div>
            <div className="space-y-3 md:hidden">
              {sel.map(q => (
                <section key={q.id} className="card p-4">
                  <div className="mb-2 flex items-center justify-between gap-2"><h3 className="font-semibold text-ink">{q.supplierName ?? 'Unknown'}</h3>{q.status !== 'VERIFIED' && <StatusBadge status={q.status} />}</div>
                  <dl className="divide-y divide-line">
                    {rows.map(([label, fn, isTotal]) => {
                      const best = isTotal && q.grandTotal != null && q.grandTotal === lo
                      return <div key={label} className="flex items-start justify-between gap-4 py-2 text-sm"><dt className="shrink-0 text-xs uppercase tracking-wide text-mute">{label}</dt><dd className={`min-w-0 break-words text-right ${best ? 'font-semibold text-emerald-700' : 'text-soft'}`}>{fn(q)}{best && <span className="ml-2 text-xs">Lowest</span>}</dd></div>
                    })}
                  </dl>
                </section>
              ))}
            </div>
            <div className="card hidden overflow-x-auto md:block">
              <table className="w-full min-w-[640px]">
                <thead className="border-b border-line"><tr><th className="th w-40" />{sel.map(q => <th key={q.id} className="th text-ink">{q.supplierName ?? 'Unknown'} {q.status !== 'VERIFIED' && <StatusBadge status={q.status} />}</th>)}</tr></thead>
                <tbody className="divide-y divide-line">
                  {rows.map(([label, fn, isTotal]) => (
                    <tr key={label}>
                      <td className="td text-xs uppercase tracking-wide text-mute">{label}</td>
                      {sel.map(q => {
                        const best = isTotal && q.grandTotal != null && q.grandTotal === lo
                        return <td key={q.id} className={`td ${best ? 'font-semibold text-emerald-700' : 'text-soft'}`}>{fn(q)}{best && <span className="ml-2 text-xs">Lowest</span>}</td>
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Async>}
      {query && picked.length < 2 && !!cands.data?.results.length && <Empty>Select at least two quotations to compare.</Empty>}
    </div>
  )
}
