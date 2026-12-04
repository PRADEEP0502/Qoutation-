import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Search as SearchIcon } from 'lucide-react'
import { api, useLoad } from '@/services/api'
import { Async, Empty, PageHeader, StatusBadge } from '@/components/ui'
import { fmtDate, inr } from '@/lib/format'

const examples = ['hydraulic press 2025', 'pump under 50k', '5T machine', 'bearing', 'lowest price gearbox']
const SIZE = 20

export default function SearchPage() {
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') ?? '')
  const g = (k: string) => params.get(k) ?? ''
  const cat = g('cat'), book = g('book'), year = g('year'), sort = g('sort'), min = g('min'), max = g('max')
  const unverified = g('unv') === '1'
  const page = Number(g('page') || 0)
  const cats = useLoad(() => api.categories(), [])

  const setParam = (k: string, v: string, keepPage = false) => {
    const p = new URLSearchParams(params)
    if (v) p.set(k, v); else p.delete(k)
    if (!keepPage) p.delete('page')
    setParams(p)
  }

  const res = useLoad(() => api.search({
    q: g('q'), categoryId: cat ? Number(cat) : undefined, bookId: book ? Number(book) : undefined, year: year ? Number(year) : undefined,
    minPrice: min || undefined, maxPrice: max || undefined, includeUnverified: unverified, sort: sort || undefined, page, size: SIZE,
  }), [params.toString()])

  const d = res.data
  const pages = d ? Math.ceil(d.total / SIZE) : 0
  const it = d?.interpreted

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Smart Search" subtitle="Across all quotation books: machine, material, supplier, quotation no., specs, category, year." />

      <form className="relative" onSubmit={e => { e.preventDefault(); setParam('q', q.trim()) }}>
        <SearchIcon size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-mute" />
        <input className="input py-3 pl-11 text-base" value={q} onChange={e => setQ(e.target.value)} placeholder='Try "hydraulic press 2025" or "pump under 50k"' />
      </form>
      <div className="mt-2 flex flex-wrap gap-2 text-xs">
        {examples.map(e => <button key={e} className="rounded-full border border-line px-2.5 py-1 text-soft hover:border-brand hover:text-brand-deep" onClick={() => { setQ(e); setParam('q', e) }}>{e}</button>)}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <select className="input w-auto" value={cat} onChange={e => setParam('cat', e.target.value)}>
          <option value="">All categories</option>{(cats.data ?? []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input className="input w-28" inputMode="numeric" placeholder="Year" value={year} onChange={e => setParam('year', e.target.value.replace(/\D/g, '').slice(0, 4))} />
        <input className="input w-28" inputMode="numeric" placeholder="Min ₹" value={min} onChange={e => setParam('min', e.target.value.replace(/\D/g, ''))} />
        <input className="input w-28" inputMode="numeric" placeholder="Max ₹" value={max} onChange={e => setParam('max', e.target.value.replace(/\D/g, ''))} />
        <select className="input w-auto" value={sort} onChange={e => setParam('sort', e.target.value)}>
          <option value="">Best match</option><option value="date_desc">Newest first</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option>
        </select>
        <label className="flex items-center gap-2 text-sm text-soft">
          <input type="checkbox" checked={unverified} onChange={e => setParam('unv', e.target.checked ? '1' : '')} /> Include unverified drafts
        </label>
        {book && <button className="btn-ghost" onClick={() => setParam('book', '')}>Book filter ✕</button>}
      </div>

      <Async loading={res.loading && !d} error={res.error}>
        {d && (
          <>
            <p className="mt-4 text-sm text-mute">
              {d.total} result{d.total === 1 ? '' : 's'}
              {it && (it.year || it.maxPrice || it.minPrice || it.sort) && <> · understood:
                {it.year && <> year <b className="text-brand-deep">{it.year}</b></>}
                {it.maxPrice && <> under <b className="text-brand-deep">{inr(it.maxPrice)}</b></>}
                {it.minPrice && <> above <b className="text-brand-deep">{inr(it.minPrice)}</b></>}
                {it.sort && <> sorted by <b className="text-brand-deep">{it.sort}</b></>}</>}
            </p>
            {!unverified && <p className="mt-1 text-xs text-mute">Only verified quotations are shown. Tick "Include unverified drafts" to see AI drafts too.</p>}

            <div className="mt-3 space-y-2">
              {d.results.map(x => (
                <Link key={x.id} to={`/quotations/${x.id}`} className="card flex flex-wrap items-center justify-between gap-3 p-4 transition hover:border-brand/50">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-ink">{x.item ?? 'Item not recorded'}</span>
                      {x.status !== 'VERIFIED' && <StatusBadge status={x.status} />}
                    </div>
                    <div className="mt-0.5 truncate text-sm text-mute">{x.specs ?? 'Specifications not captured'}</div>
                    <div className="mt-1 text-xs text-mute">{x.supplier ?? 'Unknown supplier'} · {x.quotationNo ?? 'No quote no.'} · {fmtDate(x.quotationDate)} · {x.bookNumber}, page {x.pageNumber}</div>
                    {x.matchReason && <div className="mt-0.5 text-xs text-brand-deep">{x.matchReason}</div>}
                  </div>
                  <div className="text-right font-semibold text-ink">{inr(x.amount)}</div>
                </Link>
              ))}
              {!d.results.length && <Empty>No quotations match. Try fewer words, remove filters, or include unverified drafts.</Empty>}
            </div>

            {pages > 1 && (
              <div className="mt-4 flex items-center justify-center gap-3 text-sm">
                <button className="btn-ghost" disabled={page <= 0} onClick={() => setParam('page', String(page - 1), true)}>Previous</button>
                <span className="text-mute">Page {page + 1} of {pages}</span>
                <button className="btn-ghost" disabled={page + 1 >= pages} onClick={() => setParam('page', String(page + 1), true)}>Next</button>
              </div>
            )}
          </>
        )}
      </Async>
    </div>
  )
}
