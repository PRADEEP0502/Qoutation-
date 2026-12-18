import { Fragment, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowUp, ArrowUpDown, CalendarDays, ChevronDown, ChevronRight, Download, Filter, Mail, MapPin, Phone, X } from 'lucide-react'
import { api, useLoad, type Quotation, type SupplierSummary } from '@/services/api'
import { Async, DOC_TYPES, DocTypeBadge, Empty, PageHeader, StatusBadge } from '@/components/ui'
import { cn, download, fmtDate, inr, toCsv } from '@/lib/format'

/** yyyy-mm-dd in local time, the same shape as quotationDate. */
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const shift = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); return iso(d) }

const RANGES = ['all', 'today', 'yesterday', '7d', '30d', 'month', 'lastmonth', 'year', 'custom'] as const
type Range = typeof RANGES[number]
const RANGE_LABEL: Record<Range, string> = {
  all: 'All Dates', today: 'Today', yesterday: 'Yesterday', '7d': 'Last 7 Days', '30d': 'Last 30 Days',
  month: 'This Month', lastmonth: 'Last Month', year: 'This Year', custom: 'Custom Range',
}

function bounds(r: Range, from: string, to: string): [string | null, string | null] {
  const now = new Date()
  switch (r) {
    case 'today': return [iso(now), iso(now)]
    case 'yesterday': return [shift(-1), shift(-1)]
    case '7d': return [shift(-6), iso(now)]
    case '30d': return [shift(-29), iso(now)]
    case 'month': return [iso(new Date(now.getFullYear(), now.getMonth(), 1)), iso(now)]
    case 'lastmonth': return [iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)), iso(new Date(now.getFullYear(), now.getMonth(), 0))]
    case 'year': return [iso(new Date(now.getFullYear(), 0, 1)), iso(now)]
    case 'custom': return [from || null, to || null]
    default: return [null, null]
  }
}

const STATUS_OPTIONS = [['open', 'All except rejected'], ['VERIFIED', 'Verified'], ['NEEDS_REVIEW', 'Needs review'], ['DRAFT', 'Draft'], ['REJECTED', 'Rejected / merged'], ['any', 'Every status']] as const
type SortKey = 'id' | 'date' | 'supplier' | 'amount'
const amountOf = (q: Quotation) => q.grandTotal ?? q.basicAmount

export default function Suppliers() {
  const [params, setParams] = useSearchParams()
  const get = (k: string, d = '') => params.get(k) ?? d
  const set = (patch: Record<string, string>) => {
    const n = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) { if (v) n.set(k, v); else n.delete(k) }
    setParams(n, { replace: true })
  }
  const range = (RANGES as readonly string[]).includes(get('range')) ? get('range') as Range : 'all'
  const supplier = get('supplier'), category = get('category'), status = get('status', 'open'), text = get('q'), type = get('type')
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'date', desc: true })
  const [open, setOpen] = useState<Set<number>>(new Set())

  const r = useLoad(() => Promise.all([api.allQuotations(), api.supplierSummary()]), [])
  const all = r.data?.[0]
  const suppliers = r.data?.[1]

  const categories = useMemo(() => [...new Map((all ?? []).map(q => [q.categoryId, q.categoryName])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [all])
  const sup: SupplierSummary | undefined = suppliers?.find(s => String(s.id) === supplier)

  const rows = useMemo(() => {
    if (!all) return []
    const [lo, hi] = bounds(range, get('from'), get('to'))
    const t = text.trim().toLowerCase()
    const out = all.filter(q =>
      (status === 'any' || (status === 'open' ? q.status !== 'REJECTED' : q.status === status)) &&
      (!supplier || (supplier === 'none' ? q.supplierId == null : String(q.supplierId) === supplier)) &&
      (!category || String(q.categoryId) === category) &&
      (!type || (type === 'BILLS' ? q.docType !== 'QUOTATION' : q.docType === type)) &&
      (range === 'all' || (q.quotationDate != null && (!lo || q.quotationDate >= lo) && (!hi || q.quotationDate <= hi))) &&
      (!t || [q.supplierName, q.quotationNo, q.referenceNo, q.bookNumber, q.bookName, ...q.items.flatMap(i => [i.itemName, i.modelNumber, i.brand, i.capacity])]
        .some(v => v?.toLowerCase().includes(t))))
    const dir = sort.desc ? -1 : 1
    const val = (q: Quotation): string | number | null =>
      sort.key === 'id' ? q.id : sort.key === 'date' ? q.quotationDate : sort.key === 'supplier' ? q.supplierName?.toLowerCase() ?? null : amountOf(q)
    // empty values always go last, whichever way the column is sorted
    return out.sort((a, b) => { const x = val(a), y = val(b); if (x == null) return y == null ? b.id - a.id : 1; if (y == null) return -1; return (x < y ? -1 : x > y ? 1 : 0) * dir || b.id - a.id })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, range, params, sort])

  const total = rows.reduce((s, q) => s + (amountOf(q) ?? 0), 0)
  const missingAmount = rows.filter(q => amountOf(q) == null).length
  const filtered = range !== 'all' || supplier || category || status !== 'open' || text || type

  const toggle = (id: number) => setOpen(o => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const sortBy = (key: SortKey) => setSort(s => ({ key, desc: s.key === key ? !s.desc : key !== 'supplier' }))
  const SortHead = ({ k, children, className }: { k: SortKey; children: string; className?: string }) => (
    <th className={cn('th', className)}>
      <button onClick={() => sortBy(k)} className="inline-flex items-center gap-1 uppercase hover:text-ink">
        {children} {sort.key === k ? (sort.desc ? <ArrowDown size={12} /> : <ArrowUp size={12} />) : <ArrowUpDown size={12} className="opacity-50" />}
      </button>
    </th>
  )

  const exportCsv = () => download(`bills${sup ? '-' + sup.name.replace(/[^\w]+/g, '-') : ''}.csv`, toCsv([
    ['ID', 'Type', 'Quotation / bill no.', 'Bill date', 'Supplier', 'GSTIN', 'Items', 'Basic amount', 'GST %', 'GST amount', 'Grand total', 'Category', 'Book', 'Page', 'Status'],
    ...rows.map(q => [q.id, q.docType, q.quotationNo, q.quotationDate, q.supplierName, q.supplierGstin, q.items.map(i => i.itemName).filter(Boolean).join('; '),
      q.basicAmount, q.gstPercent, q.gstAmount, q.grandTotal, q.categoryName, q.bookNumber, q.pageNumber, q.status]),
  ]), 'text/csv')

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader title="Suppliers & Bills" subtitle="Every quotation in one list. Pick a supplier to see all of their bills and details."
        actions={<button className="btn-ghost" onClick={exportCsv} disabled={!rows.length}><Download size={16} /> CSV</button>} />

      <div className="card mb-4 space-y-4 p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="flex shrink-0 items-center gap-2 text-xs font-semibold uppercase tracking-wider text-soft"><CalendarDays size={15} className="text-brand" /> Bill date</div>
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 lg:flex-wrap lg:justify-end lg:overflow-visible lg:pb-0">
            {RANGES.map(k => (
              <button key={k} onClick={() => set({ range: k === 'all' ? '' : k })}
                className={cn('shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium transition',
                  range === k ? 'bg-brand text-white shadow-sm' : 'bg-sunken/60 text-soft hover:text-ink')}>{RANGE_LABEL[k]}</button>
            ))}
          </div>
        </div>
        {range === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <input type="date" className="input w-auto" value={get('from')} onChange={e => set({ from: e.target.value })} aria-label="From date" />
            <span className="text-mute">to</span>
            <input type="date" className="input w-auto" value={get('to')} onChange={e => set({ to: e.target.value })} aria-label="To date" />
          </div>
        )}
        <div className="border-t border-line pt-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-soft"><Filter size={14} className="text-brand" /> Filters</span>
            {filtered && <button className="flex items-center gap-1 text-xs text-mute hover:text-brand-deep" onClick={() => setParams(new URLSearchParams(), { replace: true })}><X size={13} /> Clear all</button>}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <label className="block"><span className="label">Supplier</span>
              <select className="input" value={supplier} onChange={e => set({ supplier: e.target.value })}>
                <option value="">All suppliers</option>
                {suppliers?.map(s => <option key={s.id} value={s.id}>{s.name} ({s.bills})</option>)}
                <option value="none">Supplier not captured</option>
              </select></label>
            <label className="block"><span className="label">Category</span>
              <select className="input" value={category} onChange={e => set({ category: e.target.value })}>
                <option value="">All categories</option>
                {categories.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select></label>
            <label className="block"><span className="label">Type</span>
              <select className="input" value={type} onChange={e => set({ type: e.target.value })}>
                <option value="">Quotations & bills</option>
                <option value="BILLS">Bills only (invoice, proforma, estimate)</option>
                {DOC_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select></label>
            <label className="block"><span className="label">Status</span>
              <select className="input" value={status} onChange={e => set({ status: e.target.value === 'open' ? '' : e.target.value })}>
                {STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select></label>
            <label className="block"><span className="label">Find</span>
              <input className="input" placeholder="Item, quotation no., book…" value={text} onChange={e => set({ q: e.target.value })} /></label>
          </div>
        </div>
      </div>

      {sup && (
        <div className="card mb-4 p-4">
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-ink">{sup.name}</h2>
              <div className="mt-1.5 space-y-1 text-sm text-soft">
                {sup.address && <div className="flex gap-2"><MapPin size={14} className="mt-0.5 shrink-0 text-mute" /> {sup.address}</div>}
                <div className="flex flex-wrap gap-x-5 gap-y-1">
                  {sup.phone && <span className="flex items-center gap-2"><Phone size={14} className="text-mute" /> {sup.phone}</span>}
                  {sup.email && <span className="flex items-center gap-2"><Mail size={14} className="text-mute" /> {sup.email}</span>}
                  {sup.gstin && <span>GSTIN <b className="font-medium text-ink">{sup.gstin}</b></span>}
                </div>
              </div>
            </div>
            <div className="grid shrink-0 grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-sunken/50 px-4 py-2"><div className="text-lg font-semibold text-ink">{sup.bills}</div><div className="text-[11px] text-mute">Bills</div></div>
              <div className="rounded-xl bg-sunken/50 px-4 py-2"><div className="text-lg font-semibold text-ink">{sup.verified}</div><div className="text-[11px] text-mute">Verified</div></div>
              <div className="rounded-xl bg-sunken/50 px-4 py-2"><div className="text-lg font-semibold text-ink">{sup.total != null ? inr(sup.total) : '—'}</div><div className="text-[11px] text-mute">All bills total</div></div>
            </div>
          </div>
          {(sup.firstDate || sup.lastDate) && <div className="mt-3 text-xs text-mute">Bills dated {fmtDate(sup.firstDate)} to {fmtDate(sup.lastDate)}</div>}
        </div>
      )}

      <Async loading={r.loading && !r.data} error={r.error}>
        {all && (!rows.length ? <Empty>{all.length ? 'No bills match these filters.' : 'No quotations yet. Upload a book page to start.'}</Empty> : (
          <>
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 px-1 text-sm">
              <span className="text-soft"><b className="text-ink">{rows.length}</b> bill{rows.length === 1 ? '' : 's'}</span>
              <span className="text-soft">Total <b className="text-ink">{inr(total)}</b>{missingAmount > 0 && <span className="text-xs text-amber-700"> · {missingAmount} without an amount</span>}</span>
            </div>

            <ul className="space-y-3 md:hidden">
              {rows.map(q => (
                <li key={q.id} className="card p-4">
                  <button className="block w-full text-left" onClick={() => toggle(q.id)}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-medium text-ink">{q.supplierName ?? <span className="italic text-amber-700">Supplier not captured</span>}</div>
                        <div className="mt-0.5 text-xs text-mute">#{q.id} · {q.quotationNo ?? 'No quotation no.'} · {fmtDate(q.quotationDate)}</div>
                      </div>
                      <div className="text-right"><div className="font-semibold text-ink">{inr(amountOf(q))}</div><div className="mt-1 flex justify-end gap-1"><DocTypeBadge type={q.docType} /><StatusBadge status={q.status} /></div></div>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs text-mute">
                      <span className="truncate">{q.items[0]?.itemName ?? 'Item not captured'}{q.items.length > 1 && ` +${q.items.length - 1}`}</span>
                      <span className="flex shrink-0 items-center gap-1">{q.categoryName} {open.has(q.id) ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</span>
                    </div>
                  </button>
                  {open.has(q.id) && <Details q={q} />}
                </li>
              ))}
            </ul>

            <div className="card hidden overflow-x-auto md:block">
              <table className="w-full min-w-[900px]">
                <thead className="border-b border-line"><tr>
                  <th className="th w-8" /><SortHead k="id">ID</SortHead><th className="th whitespace-nowrap">Quote no.</th><SortHead k="date">Bill date</SortHead>
                  <SortHead k="supplier">Supplier</SortHead><th className="th">Items</th><SortHead k="amount" className="text-right">Amount</SortHead>
                  <th className="th">Category · book</th><th className="th">Status</th>
                </tr></thead>
                <tbody className="divide-y divide-line">
                  {rows.map(q => (
                    <Fragment key={q.id}>
                      <tr className="cursor-pointer hover:bg-hover" onClick={() => toggle(q.id)}>
                        <td className="td pr-0 text-mute">{open.has(q.id) ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</td>
                        <td className="td text-mute">#{q.id}</td>
                        <td className="td">{q.quotationNo ? <span className="rounded-md border border-brand/25 bg-brand/5 px-2 py-0.5 text-xs font-semibold text-brand-deep">{q.quotationNo}</span> : <span className="text-mute">—</span>}</td>
                        <td className="td whitespace-nowrap text-soft">{fmtDate(q.quotationDate)}</td>
                        <td className="td font-medium text-ink">
                          {q.supplierId != null
                            ? <button className="text-left hover:text-brand-deep hover:underline" onClick={e => { e.stopPropagation(); set({ supplier: String(q.supplierId) }) }}>{q.supplierName}</button>
                            : <span className="italic text-amber-700">not captured</span>}
                        </td>
                        <td className="td max-w-[220px] truncate text-soft">{q.items[0]?.itemName ?? '—'}{q.items.length > 1 && <span className="text-xs text-mute"> +{q.items.length - 1}</span>}</td>
                        <td className="td whitespace-nowrap text-right font-semibold text-ink">{inr(amountOf(q))}</td>
                        <td className="td"><span className="rounded-md bg-sunken/70 px-2 py-0.5 text-xs font-medium uppercase text-soft">{q.categoryName}</span>
                          <div className="mt-1 whitespace-nowrap text-xs text-mute">{q.bookNumber} · p.{q.pageNumber}</div></td>
                        <td className="td"><span className="flex flex-wrap gap-1"><DocTypeBadge type={q.docType} /><StatusBadge status={q.status} /></span></td>
                      </tr>
                      {open.has(q.id) && <tr className="bg-sunken/20"><td /><td colSpan={8} className="px-4 pb-4"><Details q={q} /></td></tr>}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ))}
      </Async>
    </div>
  )
}

/** Everything captured for one bill: items, charges and terms. */
function Details({ q }: { q: Quotation }) {
  const charges: [string, number | null, string?][] = [
    ['Basic amount', q.basicAmount], ['Discount', q.discount], ['GST', q.gstAmount, q.gstPercent != null ? `${q.gstPercent}%` : undefined],
    ['Transport', q.transportCharges], ['Installation', q.installationCharges], ['Other charges', q.otherCharges],
  ]
  const terms: [string, string | null][] = [
    ['Reference no.', q.referenceNo], ['Valid until', q.validityDate ? fmtDate(q.validityDate) : null], ['Payment terms', q.paymentTerms],
    ['Delivery', q.deliveryPeriod], ['Warranty', q.warranty], ['Installation', q.installationDetails], ['Other conditions', q.otherConditions],
  ]
  return (
    <div className="mt-3 space-y-3 text-sm">
      {q.items.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="w-full min-w-[560px]">
            <thead><tr className="border-b border-line">
              <th className="th py-2">#</th><th className="th py-2">Item</th><th className="th py-2">Model / capacity</th>
              <th className="th py-2 text-right">Qty</th><th className="th py-2 text-right">Rate</th><th className="th py-2 text-right">Amount</th>
            </tr></thead>
            <tbody className="divide-y divide-line">
              {q.items.map((it, i) => (
                <tr key={it.id ?? i}>
                  <td className="td py-2 text-mute">{i + 1}</td>
                  <td className="td py-2 text-ink">{it.itemName ?? <span className="italic text-amber-700">not captured</span>}{it.brand && <span className="text-xs text-mute"> · {it.brand}</span>}</td>
                  <td className="td py-2 text-soft">{[it.modelNumber, it.capacity].filter(Boolean).join(' · ') || '—'}</td>
                  <td className="td py-2 text-right">{it.quantity ?? '—'}{it.unit && <span className="text-xs text-mute"> {it.unit}</span>}</td>
                  <td className="td py-2 text-right">{inr(it.unitRate)}</td>
                  <td className="td py-2 text-right font-medium text-ink">{inr(it.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        <dl className="rounded-lg border border-line bg-surface p-3">
          {charges.filter(([, v]) => v != null).map(([l, v, extra]) => (
            <div key={l} className="flex justify-between gap-3 py-0.5"><dt className="text-soft">{l}{extra && <span className="text-xs text-mute"> ({extra})</span>}</dt><dd className="tabular-nums">{inr(v)}</dd></div>
          ))}
          <div className="mt-1 flex justify-between gap-3 border-t border-line pt-1.5 font-semibold text-ink"><dt>Grand total</dt><dd className="tabular-nums">{inr(q.grandTotal)}</dd></div>
        </dl>
        <dl className="rounded-lg border border-line bg-surface p-3">
          {terms.filter(([, v]) => v).map(([l, v]) => (
            <div key={l} className="grid grid-cols-[120px_1fr] gap-2 py-0.5"><dt className="text-soft">{l}</dt><dd className="break-words text-ink">{v}</dd></div>
          ))}
          {!terms.some(([, v]) => v) && <div className="text-mute">No terms captured.</div>}
        </dl>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-mute">
        <span>{q.categoryName} · {q.bookNumber} {q.bookName} · {q.documentName}, page {q.pageNumber}</span>
        <Link to={`/quotations/${q.id}`} className="btn-ghost px-3 py-1 text-xs" onClick={e => e.stopPropagation()}>Open full quotation</Link>
      </div>
    </div>
  )
}
