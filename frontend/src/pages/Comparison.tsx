import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Boxes, Download, Files, Info, Link2, Scale, Search, TrendingDown, TriangleAlert, X } from 'lucide-react'
import { api, useLoad, type Quotation } from '@/services/api'
import { Async, Badge, Empty, PageHeader, StatusBadge } from '@/components/ui'
import { cn, download, fmtDate, inr, toCsv } from '@/lib/format'
import { compareProducts, compareQuotations, findProducts, type CompareResult, type ItemGroup, type Row } from '@/lib/compare'

const MAX = 4
const pct = (a: number, b: number) => (b ? ((a - b) / b) * 100 : 0)
const qtyText = (q: number | null, u: string | null) => (q == null ? '' : `${q.toLocaleString('en-IN')}${u ? ' ' + u : ''}`)

type Mode = 'item' | 'quote'

export default function Comparison() {
  const [params, setParams] = useSearchParams()
  const mode: Mode = params.get('mode') === 'quote' ? 'quote' : 'item'
  const setMode = (m: Mode) => setParams(p => { p.set('mode', m); return p }, { replace: true })
  const [picked, setPicked] = useState<number[]>([])
  const cmp = useLoad(() => (picked.length >= 2 ? api.compare(picked) : Promise.resolve(null)), [picked.join(',')])
  // keep the order in which they were picked
  const sel = useMemo(() => picked.map(id => cmp.data?.quotations.find(q => q.id === id)).filter((q): q is Quotation => !!q), [cmp.data, picked])
  // lines the user matched by hand; they belong to this set of quotations only
  const [links, setLinks] = useState<string[][]>([])
  useEffect(() => setLinks([]), [picked.join(',')])
  const res = useMemo(() => (sel.length >= 2 ? compareQuotations(sel, links) : null), [sel, links])

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader title="Quotation Comparison" subtitle="Compare one item across every supplier, or put whole quotations side by side. Prices are always ranked on the rate per unit, never on an amount for a different quantity." />
      <div className="inline-flex rounded-xl border border-line bg-surface p-1" role="tablist">
        {([['item', 'By item', Boxes], ['quote', 'By quotation', Files]] as const).map(([m, label, Icon]) => (
          <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
            className={cn('flex items-center gap-2 rounded-lg px-4 py-2 font-display text-[11.5px] font-semibold uppercase tracking-[.07em] transition',
              mode === m ? 'bg-brand text-white shadow-sm' : 'text-soft hover:bg-hover hover:text-ink')}>
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>

      {mode === 'item'
        ? <ByItem onCompare={ids => { setPicked(ids); setMode('quote') }} />
        : <>
          <ByQuotation picked={picked} setPicked={setPicked} />
          {picked.length >= 2 && <Async loading={cmp.loading && !cmp.data} error={cmp.error}>
            {res && <Result qs={sel} res={res} links={links} setLinks={setLinks} />}
          </Async>}
        </>}
    </div>
  )
}

function ByQuotation({ picked, setPicked }: { picked: number[]; setPicked: React.Dispatch<React.SetStateAction<number[]>> }) {
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  const names = useLoad(() => api.itemNames(text.trim() || undefined), [text])
  const cands = useLoad(() => (query ? api.search({ q: query, includeUnverified: false, size: 50, sort: 'date_desc' }) : Promise.resolve(null)), [query])
  const toggle = (id: number) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : p.length >= MAX ? p : [...p, id]))
  return (
    <>
      <form className="flex flex-wrap gap-3" onSubmit={e => { e.preventDefault(); setQuery(text.trim()); setPicked([]) }}>
        <input className="input max-w-md" placeholder="Machine or material, e.g. hydraulic press" value={text} onChange={e => setText(e.target.value)} list="cmp-names" />
        <datalist id="cmp-names">{(names.data ?? []).map(n => <option key={n} value={n} />)}</datalist>
        <button className="btn-primary" disabled={!text.trim()}>Find quotations</button>
        {picked.length > 0 && <button type="button" className="btn-ghost" onClick={() => setPicked([])}>Clear {picked.length} selected</button>}
      </form>

      {query && <Async loading={cands.loading} error={cands.error}>
        {cands.data && (!cands.data.results.length ? <Empty>No verified quotations match “{query}”.</Empty> : (
          <div className="card divide-y divide-line">
            <div className="flex items-center justify-between px-4 py-2.5 text-xs text-mute"><span>Pick 2 to {MAX}</span><span>{picked.length} selected</span></div>
            {cands.data.results.map(q => (
              <label key={q.id} className={cn('flex cursor-pointer items-center gap-3 px-4 py-3 text-sm hover:bg-hover', picked.includes(q.id) && 'bg-brand/5')}>
                <input type="checkbox" className="h-4 w-4 accent-[#E00710]" checked={picked.includes(q.id)} onChange={() => toggle(q.id)} disabled={!picked.includes(q.id) && picked.length >= MAX} />
                <span className="hidden w-28 shrink-0 text-mute sm:block">{fmtDate(q.quotationDate)}</span>
                <span className="min-w-0 flex-1 text-ink">{q.supplier ?? 'Unknown supplier'} <span className="text-mute">· {q.item ?? ''}</span>
                  <span className="block text-xs text-mute sm:hidden">{fmtDate(q.quotationDate)}</span></span>
                <span className="shrink-0 font-semibold text-ink">{inr(q.amount)}</span>
              </label>
            ))}
          </div>
        ))}
      </Async>}
      {picked.length < 2 && (query ? !!cands.data?.results.length : true) && <Empty>{query ? 'Select at least two quotations to compare.' : 'Search for a machine or material, then pick 2 to 4 quotations to put side by side.'}</Empty>}
    </>
  )
}

function Step({ n, title, hint, right }: { n: number; title: string; hint?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex items-start gap-3">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand font-display text-xs font-bold text-white">{n}</span>
        <div>
          <h2 className="text-[15px] leading-7 text-ink">{title}</h2>
          {hint && <p className="text-sm text-soft">{hint}</p>}
        </div>
      </div>
      {right}
    </div>
  )
}

function ByItem({ onCompare }: { onCompare: (ids: number[]) => void }) {
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  const [latestOnly, setLatestOnly] = useState(true)
  const [chosen, setChosen] = useState<string[]>([])
  const [compared, setCompared] = useState<string[]>([]) // what the Compare button last showed
  const [picked, setPicked] = useState<number[]>([])
  const results = useRef<HTMLElement>(null)
  const names = useLoad(() => api.itemNames(text.trim() || undefined), [text])
  const hist = useLoad(() => (query ? api.rateHistory(query) : Promise.resolve(null)), [query])
  const products = useMemo(() => (hist.data ? findProducts(hist.data.points) : []), [hist.data])
  // a search that finds a single product opens it straight away
  useEffect(() => { const one = products.length === 1 ? [products[0].key] : []; setChosen(one); setCompared(one); setPicked([]) }, [products])
  const sel = useMemo(() => products.filter(p => compared.includes(p.key)), [products, compared])
  const stale = chosen.length > 0 && (chosen.length !== compared.length || chosen.some(k => !compared.includes(k)))
  const runCompare = () => {
    setCompared(chosen); setPicked([])
    setTimeout(() => results.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }
  const groups = useMemo(() => compareProducts(sel, latestOnly), [sel, latestOnly])
  const multi = sel.length > 1
  // full quotations can only be compared when the rows come from at least two different quotations
  const shown = groups.flatMap(g => g.entries.map(e => e.point))
  const quoteCount = new Set(shown.map(p => p.quotationId)).size
  const onlySupplier = quoteCount === 1 ? shown[0].supplier : null
  const toggle = (id: number) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : p.length >= MAX ? p : [...p, id]))
  const choose = (k: string) => setChosen(c => (c.includes(k) ? c.filter(x => x !== k) : [...c, k]))

  const exportCsv = () => download('item-comparison.csv', toCsv([
    ['Item', 'Specification', 'Rank', 'Supplier', 'Date', 'Quantity', 'Unit', 'Rate per unit', 'GST %', 'Rate per unit with GST', 'Above lowest', 'Amount for their quantity', 'Quotation'],
    ...groups.flatMap(g => g.entries.map((e, i) => [g.label, g.spec, i + 1, e.point.supplier, e.point.date, e.point.quantity, e.point.unit, e.rate, e.point.gstPercent,
      e.rateGst != null ? Math.round(e.rateGst * 100) / 100 : '', Math.round(e.diff * 100) / 100, e.point.amount, `${e.point.bookNumber} p.${e.point.pageNumber}`])),
  ]), 'text/csv')

  return (
    <div className="space-y-6">
      {/* 1 · search */}
      <section className="space-y-3">
        <Step n={1} title="Search an item" />
        <form className="flex flex-wrap items-center gap-3" onSubmit={e => { e.preventDefault(); setQuery(text.trim()) }}>
          <div className="relative w-full max-w-md">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
            <input className="input pl-9" placeholder="e.g. cpvc pipe, 5 ton hydraulic press" value={text} onChange={e => setText(e.target.value)} list="item-names" />
          </div>
          <datalist id="item-names">{(names.data ?? []).map(n => <option key={n} value={n} />)}</datalist>
          <button className="btn-primary" disabled={!text.trim()}>Find products</button>
        </form>
      </section>

      {!query && <Empty>Search an item, pick the exact product, and see every supplier’s rate for it, cheapest first.</Empty>}
      {query && <Async loading={hist.loading} error={hist.error}>
        {hist.data && (!products.length ? <Empty>No verified quotation has “{query}”.</Empty> : (
          <>
            {/* 2 · choose products */}
            <section className="space-y-3">
              <Step n={2} title="Choose the product"
                hint={<>{products.length} product{products.length === 1 ? '' : 's'} found. Tick the one to compare. Tick more than one only if they can replace each other, e.g. the same pipe in two brands.</>}
 />
              <div className="card overflow-hidden">
                <div className="max-h-[26rem] overflow-auto">
                  <table className="w-full">
                    <thead className="sticky top-0 z-10 border-b border-line bg-sunken"><tr>
                      <th className="th w-12" />
                      <th className="th">Product</th>
                      <th className="th hidden sm:table-cell">Unit</th>
                      <th className="th text-right">Suppliers</th>
                      <th className="th text-right">Lowest rate</th>
                      <th className="th hidden text-right md:table-cell">Latest quote</th>
                    </tr></thead>
                    <tbody className="divide-y divide-line">
                      {products.map(p => {
                        const on = chosen.includes(p.key)
                        return (
                          <tr key={p.key} onClick={() => choose(p.key)} className={cn('cursor-pointer transition hover:bg-hover', on && 'bg-brand/[.05]')}>
                            <td className="td"><input type="checkbox" aria-label={`Choose ${p.label}`} className="h-4 w-4 accent-[#E00710]" checked={on} onChange={() => choose(p.key)} onClick={e => e.stopPropagation()} /></td>
                            <td className="td">
                              <div className={cn('break-words text-sm text-ink', on ? 'font-semibold' : 'font-medium')}>{p.label}</div>
                              {(!!p.spec || p.units.length > 0) &&<div className="mt-0.5 text-xs text-mute sm:hidden">{[p.spec, p.units.join(' / ') && `per ${p.units.join(' / ')}`].filter(Boolean).join(' · ')}</div>}
                              {p.spec && <div className="mt-0.5 hidden text-xs text-mute sm:block">{p.spec}</div>}
                            </td>
                            <td className={cn('td hidden text-sm sm:table-cell', p.units.length > 1 ? 'text-amber-700' : 'text-soft')}>{p.units.join(' / ') || '—'}</td>
                            <td className="td text-right text-sm text-soft">{p.suppliers}</td>
                            <td className="td whitespace-nowrap text-right text-sm font-semibold text-ink">{p.lowest != null ? inr(p.lowest) : <span className="font-normal text-mute">—</span>}</td>
                            <td className="td hidden whitespace-nowrap text-right text-sm text-soft md:table-cell">{p.latest ? fmtDate(p.latest) : '—'}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface px-4 py-3">
                  <span className="text-sm text-soft">{chosen.length ? <><b className="text-ink">{chosen.length}</b> product{chosen.length === 1 ? '' : 's'} selected</> : 'Tick one or more products'}</span>
                  <div className="flex gap-2">
                    {chosen.length > 0 && <button className="btn-ghost" onClick={() => { setChosen([]); setCompared([]); setPicked([]) }}>Clear</button>}
                    <button className="btn-primary" disabled={!chosen.length || !stale && compared.length > 0} onClick={runCompare}>
                      <Scale size={15} /> {compared.length && !stale ? 'Compared' : `Compare${chosen.length > 1 ? ` ${chosen.length} products` : ''}`}
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* 3 · compare suppliers */}
            <section ref={results} className="scroll-mt-20 space-y-3">
              <Step n={3} title="Compare suppliers"
                hint={sel.length ? 'Ranked on the rate for one unit, so 3 nos from one supplier and 1 nos from another are compared per piece.' : undefined}
                right={sel.length > 0 && <div className="flex flex-wrap items-center gap-3">
                  <label className="flex cursor-pointer items-center gap-2 text-sm text-soft">
                    <input type="checkbox" className="h-4 w-4 accent-[#E00710]" checked={latestOnly} onChange={e => setLatestOnly(e.target.checked)} />
                    Latest quote per supplier only
                  </label>
                  <button className="btn-ghost" onClick={exportCsv}><Download size={15} /> CSV</button>
                </div>} />
              {stale && sel.length > 0 && <p className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-800"><Info size={15} /> Your selection changed. Press Compare to update this table.</p>}
              {!sel.length ? <Empty>Tick a product above and press Compare.</Empty>
                : groups.map((g, gi) => <ItemTable key={gi} g={g} multi={multi} picked={picked} toggle={toggle} />)}
              {groups.length > 1 && <p className="flex items-start gap-2 text-xs text-mute"><Info size={14} className="mt-px shrink-0" /> Quotes in different units are kept in separate tables, because their rates cannot be compared.</p>}
            </section>

            {/* 4 · full quotations */}
            {sel.length > 0 && quoteCount < 2 && groups.some(g => g.entries.length) && (
              <section className="flex items-start gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-sm">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-sunken font-display text-xs font-bold text-mute">4</span>
                <div>
                  <div className="font-semibold text-ink">Nothing to compare yet</div>
                  <div className="text-soft">All these rates come from one quotation{onlySupplier ? <> (<b className="text-ink">{onlySupplier}</b>)</> : ''}. Tick another product above, or upload another supplier’s quotation for it, to compare.</div>
                </div>
              </section>
            )}
            {sel.length > 0 && quoteCount >= 2 && (
              <section className={cn('z-20 rounded-xl border border-line bg-surface/95 px-3 py-2 shadow-card backdrop-blur sm:px-4 sm:py-3', picked.length >= 2 && 'sticky bottom-20 md:bottom-4')}>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="hidden h-7 w-7 shrink-0 place-items-center rounded-full bg-brand font-display text-xs font-bold text-white sm:grid">4</span>
                    <div className="min-w-0 text-sm">
                      <div className="hidden font-semibold text-ink sm:block">Compare full quotations</div>
                      <div className="text-soft">{picked.length === 0 ? <>Tick 2 to {MAX} in the <b className="text-ink">Pick</b> column<span className="hidden sm:inline"> to see their whole quotations side by side</span>.</>
                        : picked.length === 1 ? <><b className="text-ink">1</b> picked — tick one more.</>
                          : <><b className="text-ink">{picked.length}</b> picked{picked.length >= MAX ? ' (maximum)' : ''}.</>}</div>
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {picked.length > 0 && <button className="btn-ghost hidden sm:inline-flex" onClick={() => setPicked([])}>Clear</button>}
                    <button className="btn-primary" disabled={picked.length < 2} onClick={() => onCompare(picked)}><Files size={15} /> Compare{picked.length >= 2 ? ` ${picked.length}` : ''}<span className="hidden sm:inline">{' quotations'}</span></button>
                  </div>
                </div>
              </section>
            )}
          </>
        ))}
      </Async>}
    </div>
  )
}

function ItemTable({ g, multi, picked, toggle }: { g: ItemGroup; multi: boolean; picked: number[]; toggle: (id: number) => void }) {
  const per = g.unit ? ` / ${g.unit}` : ''
  const lo = g.entries[g.best[0]], hi = g.entries[g.worst[0]]
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <h2 className="text-[15px] text-ink">{g.label}</h2>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-mute">
            {g.spec && <span>{g.spec} ·</span>}
            <span>{(() => {
              const s = new Set(g.entries.map(e => e.point.supplier?.trim().toLowerCase() ?? `#${e.point.quotationId}`)).size
              return `${s} supplier${s === 1 ? '' : 's'}${g.entries.length > s ? ` · ${g.entries.length} rates` : ''}`
            })()}</span>
            {g.unit && <span>· per {g.unit}</span>}
            {g.qtyDiffers && <Badge tone="warn">quantities differ</Badge>}
          </div>
        </div>
        {lo && hi && (
          <p className="text-sm text-soft sm:text-right">
            Lowest: <b className="whitespace-nowrap text-emerald-700">{inr(round2(lo.value))}{per}</b>{g.useGst ? ' with GST' : ''} from {lo.point.supplier ?? 'unknown'}.
            <br className="hidden sm:block" /> Highest ({hi.point.supplier ?? 'unknown'}) is <b className="whitespace-nowrap text-ink">{inr(round2(hi.diff))}</b> ({hi.diffPct.toFixed(1)}%) more.
          </p>
        )}
      </div>
      {!g.entries.length ? <p className="px-5 py-4 text-sm text-mute">These lines have no rate written, so they cannot be ranked.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px]">
            <thead className="border-b border-line"><tr>
              <th className="th w-14 text-brand-deep" title="Tick 2 to 4 to compare their full quotations">Pick</th>
              <th className="th w-10">#</th>
              <th className="th">Supplier</th>
              <th className="th">Rate{per}</th>
              <th className="th">GST</th>
              <th className="th">With GST{per}</th>
              <th className="th">Above lowest</th>
              <th className="th">Their qty · amount</th>
              <th className="th">Source</th>
            </tr></thead>
            <tbody className="divide-y divide-line">
              {g.entries.map((e, i) => {
                const best = g.best.includes(i), worst = g.worst.includes(i), p = e.point
                return (
                  <tr key={p.quotationId + '-' + i} className={cn('align-top', best && 'bg-emerald-500/[.06]', worst && 'bg-red-500/[.04]')}>
                    <td className="td">{g.entries.findIndex(x => x.point.quotationId === p.quotationId) === i
                      ? <input type="checkbox" aria-label="Pick quotation" className="h-4 w-4 accent-[#E00710]" checked={picked.includes(p.quotationId)}
                        onChange={() => toggle(p.quotationId)} disabled={!picked.includes(p.quotationId) && picked.length >= MAX} />
                      : <span className="block text-[11px] leading-tight text-mute" title="This line is in the same quotation as a row above">same quote ↑</span>}</td>
                    <td className="td font-semibold text-mute">{i + 1}</td>
                    <td className="td">
                      <div className="font-medium text-ink">{p.supplier ?? 'Unknown supplier'}</div>
                      {multi && <div className="mt-0.5 text-xs font-medium text-soft">{p.item}{p.capacity ? ` · ${p.capacity}` : ''}</div>}
                      <div className="text-xs text-mute">{fmtDate(p.date)}{!multi && p.item !== g.label ? ` · ${p.item}` : ''}{!multi && p.capacity && !g.spec.includes(p.capacity) ? ` · ${p.capacity}` : ''}</div>
                      {best && <div className="mt-1"><Badge tone="ok">Lowest</Badge></div>}
                      {worst && <div className="mt-1"><Badge tone="bad">Highest</Badge></div>}
                    </td>
                    <td className={cn('td font-semibold', !g.useGst && (best ? 'text-emerald-700' : worst ? 'text-red-600' : 'text-ink'), g.useGst && 'text-ink')}>
                      {inr(e.rate)}{e.point.derived && <span className="ml-1 text-[10px] font-normal text-mute">calc.</span>}
                    </td>
                    <td className="td text-soft">{p.gstPercent != null ? `${p.gstPercent}%` : 'not stated'}</td>
                    <td className={cn('td font-semibold', g.useGst ? (best ? 'text-emerald-700' : worst ? 'text-red-600' : 'text-ink') : 'text-mute')}>{e.rateGst != null ? inr(round2(e.rateGst)) : '—'}</td>
                    <td className="td text-soft">{e.diff > 0.004 ? <>{inr(round2(e.diff))} <span className="text-xs text-mute">({e.diffPct.toFixed(1)}%)</span></> : '—'}</td>
                    <td className="td text-xs text-mute">{p.quantity != null ? `${p.quantity.toLocaleString('en-IN')}${p.unit ? ' ' + p.unit : ''}` : 'qty not stated'}{p.amount != null ? ` · ${inr(p.amount)}` : ''}</td>
                    <td className="td whitespace-nowrap text-xs"><Link className="text-brand-deep hover:underline" to={`/quotations/${p.quotationId}`}>{p.bookNumber} · p.{p.pageNumber}</Link>
                      {p.status !== 'VERIFIED' && <span className="ml-1.5"><StatusBadge status={p.status} /></span>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {(g.qtyDiffers || g.older > 0 || g.unpriced > 0 || !g.useGst && g.entries.some(e => e.point.gstPercent != null)) && (
        <ul className="space-y-1 border-t border-line px-5 py-3 text-xs text-mute">
          {g.qtyDiffers && <li className="flex gap-1.5"><Info size={13} className="mt-px shrink-0" /> Suppliers quoted different quantities. The amount column is for their own quantity and is not used to rank.</li>}
          {!g.useGst && g.entries.some(e => e.point.gstPercent != null) && <li className="flex gap-1.5"><Info size={13} className="mt-px shrink-0" /> GST % is missing on some quotes, so rates are ranked before GST.</li>}
          {g.older > 0 && <li className="flex gap-1.5"><Info size={13} className="mt-px shrink-0" /> {g.older} older quote{g.older === 1 ? '' : 's'} from the same supplier hidden. Untick “Latest quote per supplier only” to see them.</li>}
          {g.unpriced > 0 && <li className="flex gap-1.5"><TriangleAlert size={13} className="mt-px shrink-0 text-amber-700" /> {g.unpriced} matching line{g.unpriced === 1 ? ' has' : 's have'} no rate and {g.unpriced === 1 ? 'is' : 'are'} not ranked.</li>}
        </ul>
      )}
    </section>
  )
}

const round2 = (v: number) => Math.round(v * 100) / 100

/** "priced at 3 nos for everyone" when one common item, else a general phrase */
function sameQtyText(res: CompareResult) {
  const common = res.rows.filter(r => r.common)
  if (common.length === 1) return `priced at ${qtyText(common[0].refQty, common[0].cells.find(c => c?.unit)?.unit ?? null)} for every supplier`
  return 'each priced at the same quantity for every supplier'
}

function Result({ qs, res, links, setLinks }: { qs: Quotation[]; res: CompareResult; links: string[][]; setLinks: React.Dispatch<React.SetStateAction<string[][]>> }) {
  const compared = res.rows.filter(r => priced(r) >= 2 || r.cells.filter(Boolean).length >= 2)
  const loose = res.rows.filter(r => !compared.includes(r))
  const name = (i: number) => qs[i].supplierName ?? `Quotation #${qs[i].id}`
  const fair = res.fair
  const fairVals = fair ? (fair.useGst ? fair.withGst.map(v => v!) : fair.basic) : []
  const partial = res.rows.filter(r => !r.common).length
  const unverified = qs.filter(q => q.status !== 'VERIFIED').length
  const gstUnknown = qs.filter(q => q.gstPercent == null).length

  const exportCsv = () => download('comparison.csv', toCsv([
    ['Item', 'Specification', ...qs.flatMap(q => [`${q.supplierName ?? '#' + q.id} rate`, 'Qty', 'Amount'])],
    ...res.rows.map(r => [r.label, r.spec, ...r.cells.flatMap(c => (c ? [c.rate, qtyText(c.qty, c.unit), c.amount] : ['not quoted', '', '']))]),
    [],
    ['Basic amount', '', ...qs.flatMap(q => [q.basicAmount, '', ''])],
    ['GST %', '', ...qs.flatMap(q => [q.gstPercent, '', ''])],
    ['Grand total (as quoted)', '', ...qs.flatMap(q => [q.grandTotal, '', ''])],
    ...(fair ? [[`Like-for-like total (${fair.rows} common items${fair.useGst ? ', with GST' : ''})`, '', ...fairVals.flatMap(v => [Math.round(v), '', ''])]] : []),
  ]), 'text/csv')

  return (
    <div className="space-y-5">
      {/* verdict */}
      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
          <h2 className="flex items-center gap-2 text-[15px] text-ink"><Scale size={17} className="text-brand" /> Verdict</h2>
          <button className="btn-ghost" onClick={exportCsv}><Download size={15} /> CSV</button>
        </div>
        <div className="space-y-4 p-5">
          {fair && fair.best.length ? (() => {
            const b = fair.best[0], w = fair.worst[0], diff = fairVals[w] - fairVals[b]
            // with 3+ suppliers also show the gap to the next cheapest one, not only to the dearest
            const next = fairVals.map((v, i) => ({ v, i })).filter(x => !fair.best.includes(x.i)).sort((x, y) => x.v - y.v)[0]
            const showNext = next && next.i !== w
            return (
              <div className="flex flex-col gap-4 md:flex-row md:items-center">
                <div className="flex items-center gap-3">
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-emerald-500/10 text-emerald-700"><TrendingDown size={22} /></span>
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-[.1em] text-mute">Lowest like-for-like</div>
                    <div className="text-lg font-semibold text-ink">{fair.best.map(name).join(' & ')}</div>
                  </div>
                </div>
                <p className="text-sm text-soft md:ml-auto md:max-w-xl md:text-right">
                  On the <b className="text-ink">{fair.rows}</b> item{fair.rows === 1 ? '' : 's'} every supplier quoted, {sameQtyText(res)}{fair.useGst ? ' and including each one’s GST' : ' (before GST)'}:
                  {' '}<b className="text-emerald-700 whitespace-nowrap">{inr(Math.round(fairVals[b]))}</b> vs <b className="text-red-600 whitespace-nowrap">{inr(Math.round(fairVals[w]))}</b> from {name(w)}
                  {' '}— <b className="text-ink whitespace-nowrap">{inr(Math.round(diff))}</b> ({pct(fairVals[w], fairVals[b]).toFixed(1)}%) cheaper.
                  {showNext && <>
                    {' '}Next lowest is {name(next.i)} at <b className="text-ink whitespace-nowrap">{inr(Math.round(next.v))}</b>
                    {' '}(<b className="text-ink whitespace-nowrap">{inr(Math.round(next.v - fairVals[b]))}</b> more).
                  </>}
                </p>
              </div>
            )
          })() : fair ? (
            <p className="flex items-start gap-2 text-sm text-soft"><Info size={16} className="mt-0.5 shrink-0 text-mute" /> On the {fair.rows} item{fair.rows === 1 ? '' : 's'} every supplier quoted, the price is the same.</p>
          ) : (
            <p className="flex items-start gap-2 text-sm text-amber-800"><TriangleAlert size={16} className="mt-0.5 shrink-0" /> These quotations have no item in common with a rate, so no fair price winner can be named. Compare the items below one by one.</p>
          )}

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {qs.map((q, i) => (
              <div key={q.id} className={cn('rounded-xl border px-3.5 py-3', fair?.best.includes(i) ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-line')}>
                <div className="truncate text-sm font-semibold text-ink">{name(i)}</div>
                <div className="mt-0.5 text-xs text-mute">{res.compared ? <>Lowest rate on <b className="text-ink">{res.wins[i]}</b> of {res.compared} compared item{res.compared === 1 ? '' : 's'}</> : 'No item could be compared on rate'}</div>
              </div>
            ))}
          </div>

          <ul className="space-y-1 text-xs text-mute">
            {!res.sameScope && <li className="flex gap-1.5"><TriangleAlert size={13} className="mt-px shrink-0 text-amber-700" /> The quotations cover different items or quantities{partial ? ` (${partial} item${partial === 1 ? '' : 's'} quoted by only some suppliers)` : ''}, so their grand totals are not directly comparable.</li>}
            {res.rows.some(r => r.qtyDiffers) && <li className="flex gap-1.5"><Info size={13} className="mt-px shrink-0" /> Some items are quoted in different quantities. They are ranked on the rate per unit, and the like-for-like total prices every supplier at the same quantity.</li>}
            {res.rows.some(r => r.unitMismatch) && <li className="flex gap-1.5"><TriangleAlert size={13} className="mt-px shrink-0 text-amber-700" /> Some items are quoted in different units, so they are shown but not ranked.</li>}
            {gstUnknown > 0 && fair && <li className="flex gap-1.5"><Info size={13} className="mt-px shrink-0" /> GST % is missing on {gstUnknown} quotation{gstUnknown === 1 ? '' : 's'}, so the like-for-like figure is compared before GST.</li>}
            {res.rows.some(r => r.cells.some(c => c?.derived)) && <li className="flex gap-1.5"><Info size={13} className="mt-px shrink-0" /> Rates marked “calc.” were worked out as amount ÷ quantity because no rate was written.</li>}
            {unverified > 0 && <li className="flex gap-1.5"><TriangleAlert size={13} className="mt-px shrink-0 text-amber-700" /> {unverified} quotation{unverified === 1 ? ' is' : 's are'} not verified by a person yet.</li>}
          </ul>
        </div>
      </section>

      {/* item by item */}
      <ComparedItems qs={qs} rows={compared} links={links} setLinks={setLinks} />
      {loose.length > 0 && <Unmatched qs={qs} rows={loose} onLink={keys => setLinks(l => [...l, keys])} />}

      {/* totals and terms */}
      <section className="card overflow-hidden">
        <div className="border-b border-line px-5 py-4"><h2 className="text-[15px] text-ink">Charges, totals & terms</h2></div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px]">
            <tbody className="divide-y divide-line">
              <Line label="Basic amount" qs={qs} v={q => inr(q.basicAmount)} />
              <Line label="Discount" qs={qs} v={q => (q.discount != null ? inr(q.discount) : '—')} />
              <Line label="GST" qs={qs} v={q => (q.gstAmount != null || q.gstPercent != null ? `${q.gstAmount != null ? inr(q.gstAmount) : ''}${q.gstPercent != null ? ` (${q.gstPercent}%)` : ''}` : 'not stated')} />
              <Line label="Transport" qs={qs} v={q => (q.transportCharges != null ? inr(q.transportCharges) : 'not stated')} />
              <Line label="Installation" qs={qs} v={q => (q.installationCharges != null ? inr(q.installationCharges) : 'not stated')} />
              <Line label="Other charges" qs={qs} v={q => (q.otherCharges != null ? inr(q.otherCharges) : '—')} />
              <tr className="bg-sunken/30">
                <td className="td sticky left-0 z-10 w-56 bg-sunken/60 align-top">
                  <div className="text-xs font-bold uppercase tracking-[.1em] text-ink">Grand total (as quoted)</div>
                  {!res.sameScope && <div className="mt-0.5 text-[11px] normal-case text-mute">Different items / quantities — not ranked</div>}
                </td>
                {qs.map((q, i) => (
                  <td key={q.id} className={cn('td font-semibold', res.totalBest.includes(i) ? 'text-emerald-700' : res.totalWorst.includes(i) ? 'text-red-600' : 'text-ink')}>
                    {inr(q.grandTotal)}
                    {res.totalBest.includes(i) && <span className="ml-2"><Badge tone="ok">Lowest</Badge></span>}
                    {res.totalWorst.includes(i) && <span className="ml-2"><Badge tone="bad">Highest</Badge></span>}
                  </td>
                ))}
              </tr>
              {fair && (
                <tr className="bg-emerald-500/[.04]">
                  <td className="td sticky left-0 z-10 w-56 bg-surface align-top">
                    <div className="text-xs font-bold uppercase tracking-[.1em] text-ink">Like-for-like total</div>
                    <div className="mt-0.5 text-[11px] text-mute">{fair.rows} common item{fair.rows === 1 ? '' : 's'}, same quantity{fair.useGst ? ', with GST' : ', before GST'}</div>
                  </td>
                  {qs.map((q, i) => (
                    <td key={q.id} className={cn('td font-semibold', fair.best.includes(i) ? 'text-emerald-700' : fair.worst.includes(i) ? 'text-red-600' : 'text-ink')}>
                      {inr(Math.round(fairVals[i]))}
                      {fair.best.includes(i) && <span className="ml-2"><Badge tone="ok">Lowest</Badge></span>}
                      {fair.worst.includes(i) && <span className="ml-2"><Badge tone="bad">Highest</Badge></span>}
                    </td>
                  ))}
                </tr>
              )}
              <Line label="Warranty" qs={qs} v={q => q.warranty ?? '—'} />
              <Line label="Delivery" qs={qs} v={q => q.deliveryPeriod ?? '—'} />
              <Line label="Payment terms" qs={qs} v={q => q.paymentTerms ?? '—'} />
              <Line label="Valid until" qs={qs} v={q => fmtDate(q.validityDate)} />
              <Line label="Quotation" qs={qs} v={q => `${q.quotationNo ?? 'No number'} · ${fmtDate(q.quotationDate)}`} />
              <tr>
                <td className="td sticky left-0 z-10 w-56 bg-surface text-xs font-bold uppercase tracking-[.1em] text-mute">Source</td>
                {qs.map(q => <td key={q.id} className="td text-xs"><Link className="text-brand-deep hover:underline" to={`/quotations/${q.id}`}>{q.bookNumber} · p.{q.pageNumber} · open</Link></td>)}
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

function Line({ label, qs, v }: { label: string; qs: Quotation[]; v: (q: Quotation) => string }) {
  return (
    <tr>
      <td className="td sticky left-0 z-10 w-56 bg-surface text-xs font-bold uppercase tracking-[.1em] text-mute">{label}</td>
      {qs.map(q => <td key={q.id} className="td break-words text-soft">{v(q)}</td>)}
    </tr>
  )
}

const keysOf = (r: Row) => r.keys.filter((k): k is string => !!k).sort().join('|')
const priced = (r: Row) => r.cells.filter(c => c?.rate != null).length

/** Items quoted by at least two of the suppliers, ranked on the rate per unit. */
function ComparedItems({ qs, rows, links, setLinks }: { qs: Quotation[]; rows: Row[]; links: string[][]; setLinks: React.Dispatch<React.SetStateAction<string[][]>> }) {
  const name = (i: number) => qs[i].supplierName ?? `Quotation #${qs[i].id}`
  const unlink = (r: Row) => setLinks(links.filter(l => [...l].sort().join('|') !== keysOf(r)))
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-5 py-4">
        <h2 className="text-[15px] text-ink">Item by item · rate per unit</h2>
        <span className="text-xs text-mute">{rows.length} item{rows.length === 1 ? '' : 's'} compared</span>
      </div>
      {!rows.length ? <p className="px-5 py-6 text-sm text-soft">No item appears in two of these quotations yet. Match them by hand below.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] table-fixed">
            <colgroup><col className="w-[30%]" />{qs.map(q => <col key={q.id} />)}<col className="w-[14%]" /></colgroup>
            <thead className="border-b border-line"><tr>
              <th className="th sticky left-0 z-10 bg-sunken">Item</th>
              {qs.map((q, i) => <th key={q.id} className="th text-ink">{name(i)}{q.status !== 'VERIFIED' && <span className="ml-1.5"><StatusBadge status={q.status} /></span>}</th>)}
              <th className="th text-right">Difference</th>
            </tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map(r => {
                const vals = r.cells.map(c => (r.useGst ? c?.rateGst : c?.rate) ?? null)
                const lo = r.best.length ? vals[r.best[0]]! : null, hi = r.worst.length ? vals[r.worst[0]]! : null
                const unit = r.cells.find(c => c?.unit)?.unit
                return (
                  <tr key={keysOf(r)} className="align-top">
                    <td className="td sticky left-0 z-10 bg-surface">
                      <div className="break-words font-medium text-ink">{r.label}</div>
                      {r.spec && <div className="text-xs text-mute">{r.spec}</div>}
                      {r.manual && <div className="mt-1 text-xs text-soft">{r.cells.map(c => c?.item.itemName).filter((x, i, a) => x && a.indexOf(x) === i).join(' = ')}</div>}
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {r.manual && <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-semibold text-sky-700">
                          Matched by you
                          <button className="-mr-0.5 rounded-full p-0.5 hover:bg-sky-500/20" title="Undo this match" aria-label="Undo this match" onClick={() => unlink(r)}><X size={11} /></button>
                        </span>}
                        {r.unitMismatch && <Badge tone="warn">units differ</Badge>}
                        {!r.common && !r.unitMismatch && <span className="text-[11px] text-mute">{r.cells.filter(Boolean).length} of {qs.length} quoted</span>}
                        {r.qtyDiffers && !r.unitMismatch && <span className="text-[11px] text-mute">qty differs · per unit</span>}
                      </div>
                    </td>
                    {r.cells.map((c, i) => {
                      const best = r.best.includes(i), worst = r.worst.includes(i)
                      return (
                        <td key={i} className={cn('td', best && 'bg-emerald-500/[.07]', worst && 'bg-red-500/[.04]')}>
                          {!c ? <span className="text-xs text-mute">—</span> : (
                            <>
                              <div className="flex flex-wrap items-baseline gap-x-1.5">
                                <span className={cn('text-[15px] font-semibold', best ? 'text-emerald-700' : worst ? 'text-red-600' : 'text-ink')}>
                                  {c.rate != null ? inr(r.useGst && c.rateGst != null ? round2(c.rateGst) : c.rate) : <span className="text-sm font-normal text-mute">no rate</span>}
                                </span>
                                {c.unit && c.rate != null && <span className="text-xs text-mute">/ {c.unit}</span>}
                                {c.derived && <span className="text-[10px] text-mute">calc.</span>}
                              </div>
                              {c.rate != null && <div className="text-xs text-mute">{r.useGst && c.rateGst != null ? `${inr(c.rate)} + ${qs[i].gstPercent}% GST` : qs[i].gstPercent != null ? 'before GST' : 'GST not stated'}</div>}
                              <div className="text-xs text-mute">{[qtyText(c.qty, c.unit) && `Qty ${qtyText(c.qty, c.unit)}`, c.amount != null && `= ${inr(c.amount)}`].filter(Boolean).join(' ')}</div>
                              {best && <div className="mt-1.5"><Badge tone="ok">Lowest</Badge></div>}
                              {worst && <div className="mt-1.5"><Badge tone="bad">Highest</Badge></div>}
                            </>
                          )}
                        </td>
                      )
                    })}
                    <td className="td text-right">
                      {lo != null && hi != null ? <>
                        <div className="font-semibold text-ink">{inr(round2(hi - lo))}{unit && <span className="text-xs font-normal text-mute"> / {unit}</span>}</div>
                        <div className="text-xs text-mute">{pct(hi, lo).toFixed(1)}% more</div>
                      </> : <span className="text-xs text-mute">{r.unitMismatch ? 'not comparable' : 'same price'}</span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

/** Lines only one supplier quoted. The user can tick lines from different suppliers and compare them as one item. */
function Unmatched({ qs, rows, onLink }: { qs: Quotation[]; rows: Row[]; onLink: (keys: string[]) => void }) {
  const [sel, setSel] = useState<string[]>([]) // at most one per quotation
  const name = (i: number) => qs[i].supplierName ?? `Quotation #${qs[i].id}`
  const byQuote = qs.map((_, qi) => rows.filter(r => r.cells[qi]).map(r => ({ key: r.keys[qi]!, cell: r.cells[qi]! })))
  const pick = (qi: number, key: string) => setSel(s => (s.includes(key) ? s.filter(k => k !== key) : [...s.filter(k => !k.startsWith(qi + ':')), key]))
  const link = () => { onLink(sel); setSel([]) }
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <h2 className="text-[15px] text-ink">Not matched · {rows.length} line{rows.length === 1 ? '' : 's'}</h2>
          <p className="mt-0.5 text-sm text-soft">Only one supplier quoted these, or the names differ too much to match. If two of them are the same item, tick one in each column and compare.</p>
        </div>
        <button className="btn-primary" disabled={sel.length < 2} onClick={link}><Link2 size={15} /> Compare as same item{sel.length >= 2 ? ` (${sel.length})` : ''}</button>
      </div>
      <div className={cn('grid divide-y divide-line sm:divide-x sm:divide-y-0', qs.length === 2 ? 'sm:grid-cols-2' : qs.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2 lg:grid-cols-4')}>
        {byQuote.map((lines, qi) => (
          <div key={qs[qi].id} className="min-w-0">
            <div className="border-b border-line bg-sunken/50 px-4 py-2.5 text-xs font-semibold uppercase tracking-[.08em] text-ink">{name(qi)}</div>
            {!lines.length ? <p className="px-4 py-3 text-xs text-mute">Nothing left — every line is compared above.</p> : (
              <ul className="divide-y divide-line">
                {lines.map(({ key, cell }) => {
                  const on = sel.includes(key)
                  return (
                    <li key={key}>
                      <label className={cn('flex cursor-pointer items-start gap-3 px-4 py-2.5 transition hover:bg-hover', on && 'bg-brand/[.06]')}>
                        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#E00710]" checked={on} onChange={() => pick(qi, key)} />
                        <span className="min-w-0 flex-1">
                          <span className={cn('block break-words text-sm', on ? 'font-semibold text-ink' : 'text-ink')}>{cell.item.itemName ?? cell.item.modelNumber ?? 'Item'}</span>
                          <span className="block text-xs text-mute">{cell.rate != null ? <>{inr(cell.rate)}{cell.unit ? ` / ${cell.unit}` : ''}</> : 'no rate'}{qtyText(cell.qty, cell.unit) ? ` · Qty ${qtyText(cell.qty, cell.unit)}` : ''}</span>
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}
