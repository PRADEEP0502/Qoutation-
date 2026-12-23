import type { Item, Quotation, RatePoint } from '@/services/api'

/**
 * Fair quotation comparison.
 *
 * Grand totals alone are misleading: quotations often cover different items, quantities and charges. Here items are
 * matched across quotations (same product name and the same numbers such as capacity), compared on their per-unit
 * rate, and an overall winner is named only on the items that every supplier quoted, priced at the same quantity.
 */

export interface Cell { item: Item; rate: number | null; rateGst: number | null; derived: boolean; qty: number | null; unit: string | null; amount: number | null }
export interface Row {
  label: string; spec: string
  cells: (Cell | null)[]           // one per quotation, null when that quotation does not have this item
  best: number[]; worst: number[]  // quotation indexes with the lowest / highest rate (empty when not comparable)
  unitMismatch: boolean
  useGst: boolean                  // every quotation with this item states its GST %, so the rate with GST is ranked
  qtyDiffers: boolean              // suppliers quoted different quantities: ranked on the unit rate, never on the amount
  common: boolean                  // every quotation has it with a rate and the units agree
  refQty: number                   // the quantity used to price this item for every supplier
  keys: (string | null)[]          // per quotation: itemKey of the line in this row
  manual: boolean                  // the user said these lines are the same item
}

/** Identifies one line: quotation position and line position. */
export const itemKey = (qi: number, li: number) => `${qi}:${li}`
export interface FairTotals {
  rows: number                     // common items used
  basic: number[]                  // per quotation: sum of rate × refQty over the common items
  withGst: (number | null)[]       // basic plus that quotation's GST %, null when its GST % is unknown
  useGst: boolean                  // every quotation has a GST %, so the GST-inclusive figure is the one compared
  best: number[]; worst: number[]
}
export interface CompareResult {
  rows: Row[]
  fair: FairTotals | null          // null when the quotations share no comparable item
  sameScope: boolean               // same items in the same quantities everywhere: grand totals can be compared directly
  totalBest: number[]; totalWorst: number[]
  wins: number[]                   // per quotation: items where it has the lowest rate
  compared: number                 // items where a lowest rate could be named
}

const STOP = new Set(['the', 'of', 'and', 'for', 'with', 'a', 'an', 'machine', 'machines', 'nos', 'no', 'pcs', 'pc', 'set', 'sets', 'unit', 'units', 'type', 'make'])
const ALIAS: Record<string, string> = { ton: 't', tons: 't', tonne: 't', tonnes: 't', tonn: 't', mtr: 'm', mtrs: 'm', meter: 'm', meters: 'm', metre: 'm', metres: 'm', kgs: 'kg', kilogram: 'kg', ltr: 'l', ltrs: 'l', litre: 'l', litres: 'l', liter: 'l', hp: 'hp', mm: 'mm', inch: 'in', inches: 'in' }

function tokens(s: string | null | undefined): string[] {
  return (s ?? '').toLowerCase()
    .replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2')  // 5t -> 5 t
    .replace(/[^a-z0-9.]+/g, ' ').split(' ')
    .map(t => t.replace(/^\.+|\.+$/g, '')).filter(Boolean)
    .map(t => ALIAS[t] ?? t).filter(t => !STOP.has(t))
}
// distinct numbers: the capacity column often repeats the size already in the name ("5 Ton Press" + "5 Ton")
const numbers = (ts: string[]) => [...new Set(ts.filter(t => /^\d+(\.\d+)?$/.test(t)).map(Number))].sort((a, b) => a - b).join(',')

/** Same product? Names must overlap strongly, and any numbers (capacity, size) must be identical. */
type Named = Pick<Item, 'itemName' | 'capacity' | 'modelNumber'>
export function sameProduct(a: Named, b: Named): number {
  const ta = [...tokens(a.itemName), ...tokens(a.capacity), ...tokens(a.modelNumber)]
  const tb = [...tokens(b.itemName), ...tokens(b.capacity), ...tokens(b.modelNumber)]
  const na = numbers(ta), nb = numbers(tb)
  if (na && nb && na !== nb) return 0
  const wa = new Set(ta.filter(t => !/^\d/.test(t))), wb = new Set(tb.filter(t => !/^\d/.test(t)))
  if (!wa.size || !wb.size) return 0
  const inter = [...wa].filter(t => wb.has(t)).length
  const jaccard = inter / (wa.size + wb.size - inter)
  const contained = inter === Math.min(wa.size, wb.size) && inter >= 2
  return contained ? Math.max(jaccard, 0.75) : jaccard
}

const unitKey = (u: string | null) => (u ? tokens(u).join(' ') || null : null)

export function rateOf(it: Item): { rate: number | null; derived: boolean } {
  if (it.unitRate != null) return { rate: it.unitRate, derived: false }
  if (it.amount != null && it.quantity != null && it.quantity > 0) return { rate: it.amount / it.quantity, derived: true }
  return { rate: null, derived: false }
}

const extremes = (vals: (number | null)[]) => {
  const idx = vals.map((v, i) => [v, i] as const).filter((x): x is readonly [number, number] => x[0] != null)
  if (idx.length < 2) return { best: [], worst: [] }
  const lo = Math.min(...idx.map(x => x[0])), hi = Math.max(...idx.map(x => x[0]))
  if (Math.abs(hi - lo) < 0.005) return { best: [], worst: [] } // all the same price: no winner
  return { best: idx.filter(x => Math.abs(x[0] - lo) < 0.005).map(x => x[1]), worst: idx.filter(x => Math.abs(x[0] - hi) < 0.005).map(x => x[1]) }
}

/**
 * `links` are lines the user matched by hand (each a list of itemKeys from different quotations). They form their
 * own rows and are left out of the automatic matching.
 */
export function compareQuotations(qs: Quotation[], links: string[][] = []): CompareResult {
  const n = qs.length
  const groups: { items: (Item | null)[]; keys: (string | null)[]; manual: boolean }[] = []
  const linked = new Set<string>()
  for (const link of links) {
    const g = { items: Array<Item | null>(n).fill(null), keys: Array<string | null>(n).fill(null), manual: true }
    for (const k of link) {
      const [qi, li] = k.split(':').map(Number)
      const it = qs[qi]?.items[li]
      if (!it || g.items[qi]) continue
      g.items[qi] = it; g.keys[qi] = k; linked.add(k)
    }
    if (g.items.filter(Boolean).length >= 2) groups.push(g)
    else g.keys.forEach(k => k && linked.delete(k))
  }
  // group the other items into products across quotations
  qs.forEach((q, qi) => q.items.forEach((it, li) => {
    const key = itemKey(qi, li)
    if (linked.has(key)) return
    if (!it.itemName && !it.modelNumber && !it.capacity) return
    let bestG = -1, bestScore = 0
    groups.forEach((g, gi) => {
      if (g.manual || g.items[qi]) return // one item per quotation per product; hand-made rows stay as made
      const score = Math.max(...g.items.filter((x): x is Item => !!x).map(x => sameProduct(x, it)))
      if (score >= 0.6 && score > bestScore) { bestScore = score; bestG = gi }
    })
    if (bestG < 0) { groups.push({ items: Array(n).fill(null), keys: Array(n).fill(null), manual: false }); bestG = groups.length - 1 }
    groups[bestG].items[qi] = it
    groups[bestG].keys[qi] = key
  }))

  const rows: Row[] = groups.map(g => {
    const cells = g.items.map((it, qi) => {
      if (!it) return null
      const { rate, derived } = rateOf(it)
      const gst = qs[qi].gstPercent
      return { item: it, rate, rateGst: rate != null && gst != null ? rate * (1 + gst / 100) : null, derived, qty: it.quantity, unit: it.unit, amount: it.amount ?? (rate != null && it.quantity != null ? rate * it.quantity : null) }
    })
    const present = cells.filter((c): c is Cell => !!c)
    const units = new Set(present.map(c => unitKey(c.unit)).filter(Boolean))
    const unitMismatch = units.size > 1
    // same rule as the item-wise view: rank with GST when every supplier of this item states it
    const useGst = present.every(c => c.rate == null || c.rateGst != null)
    const { best, worst } = unitMismatch ? { best: [], worst: [] } : extremes(cells.map(c => (useGst ? c?.rateGst : c?.rate) ?? null))
    const lead = present[0].item
    const refQty = present.map(c => c.qty).find(v => v != null && v > 0) ?? 1
    return {
      label: lead.itemName ?? lead.modelNumber ?? 'Item',
      spec: [lead.capacity, lead.modelNumber, lead.brand].filter(Boolean).join(' · '),
      cells, best, worst, unitMismatch, useGst, refQty, keys: g.keys, manual: g.manual,
      qtyDiffers: new Set(present.map(c => c.qty).filter(v => v != null)).size > 1,
      common: !unitMismatch && cells.every(c => c?.rate != null),
    }
  })
  // items quoted by everyone first, then the rest
  rows.sort((a, b) => Number(b.common) - Number(a.common) || b.cells.filter(Boolean).length - a.cells.filter(Boolean).length)

  const common = rows.filter(r => r.common)
  let fair: FairTotals | null = null
  if (common.length) {
    const basic = qs.map((_, i) => common.reduce((s, r) => s + r.cells[i]!.rate! * r.refQty, 0))
    const withGst = qs.map((q, i) => (q.gstPercent != null ? basic[i] * (1 + q.gstPercent / 100) : null))
    const useGst = withGst.every(v => v != null)
    fair = { rows: common.length, basic, withGst, useGst, ...extremes(useGst ? withGst : basic) }
  }

  const sameScope = rows.length > 0 && rows.every(r => r.common && new Set(r.cells.map(c => c!.qty ?? 1)).size === 1)
  const totals = sameScope ? extremes(qs.map(q => q.grandTotal)) : { best: [], worst: [] }
  const wins = qs.map((_, i) => rows.filter(r => r.best.includes(i)).length)
  return { rows, fair, sameScope, totalBest: totals.best, totalWorst: totals.worst, wins, compared: rows.filter(r => r.best.length).length }
}

/* ---------- item-wise comparison: every quote of one item across all verified quotations ---------- */

export interface ItemEntry {
  point: RatePoint
  rate: number                     // rate per unit before GST
  rateGst: number | null           // rate per unit including that quotation's GST %, null when GST % is unknown
  value: number                    // the figure that is ranked: rateGst when the whole group has GST %, else rate
  diff: number; diffPct: number    // above the lowest in the group
}
export interface ItemGroup {
  label: string; spec: string; unit: string | null
  entries: ItemEntry[]             // cheapest first
  useGst: boolean
  best: number[]; worst: number[]  // entry indexes
  qtyDiffers: boolean
  older: number                    // earlier quotes of the same supplier left out (latest-only mode)
  unpriced: number                 // matching lines with no rate
}

const dateKey = (p: RatePoint) => p.date ?? ''

/* ---------- product picker: the distinct products a search found ---------- */

export interface Product {
  key: string
  label: string; spec: string
  points: RatePoint[]
  suppliers: number                // distinct suppliers with this product
  units: string[]                  // units it is quoted in
  lowest: number | null            // lowest rate per unit before GST (only when quoted in a single unit)
  latest: string | null            // date of the newest quote
}

/**
 * Strict identity for the picker: the same words (in any order, ignoring filler such as "machine" or "nos") and the
 * same numbers. "2 CPVC PIPE SDR 11 AVON 5MTR" and "2\" CPVC PIPE 5MTR SDR11 ASH" are therefore different products,
 * and the user ticks both to compare them together.
 */
export function productKey(p: Pick<RatePoint, 'item' | 'capacity' | 'modelNumber'>): string {
  const ts = [...tokens(p.item), ...tokens(p.capacity), ...tokens(p.modelNumber)]
  return [...new Set(ts.filter(t => !/^\d/.test(t)))].sort().join(' ') + '#' + numbers(ts)
}

export function findProducts(points: RatePoint[]): Product[] {
  const by = new Map<string, RatePoint[]>()
  for (const p of points) {
    const k = productKey(p)
    by.set(k, [...(by.get(k) ?? []), p])
  }
  return [...by.entries()].map(([key, pts]) => {
    // name it after the newest quote's spelling
    const lead = [...pts].sort((a, b) => dateKey(b).localeCompare(dateKey(a)))[0]
    const units = [...new Map(pts.filter(p => unitKey(p.unit)).map(p => [unitKey(p.unit)!, p.unit!])).values()]
    const rates = pts.map(p => p.rate).filter((v): v is number => v != null)
    return {
      key, points: pts,
      label: lead.item, spec: [lead.capacity, lead.modelNumber].filter(Boolean).join(' · '),
      suppliers: new Set(pts.map(p => (p.supplier ? p.supplier.trim().toLowerCase() : `#${p.quotationId}`))).size,
      units,
      lowest: rates.length && units.length <= 1 ? Math.min(...rates) : null,
      latest: dateKey(lead) || null,
    }
  }).sort((a, b) => b.suppliers - a.suppliers || b.points.length - a.points.length || a.label.localeCompare(b.label))
}

/**
 * Ranks the quotes of the products the user ticked, together, per unit. The user decided they are comparable, so no
 * fuzzy matching happens here; only different units are kept apart. In latest-only mode each supplier keeps its newest
 * quote per product, so a supplier quoting two brands shows both.
 */
export function compareProducts(products: Product[], latestOnly: boolean): ItemGroup[] {
  if (!products.length) return []
  const label = products.length === 1 ? products[0].label : products.map(p => p.label).join('  vs  ')
  const spec = products.length === 1 ? products[0].spec : ''
  const all = products.flatMap(p => p.points)
  return splitByUnit(all).map(part => rank(part, latestOnly, p => productKey(p), label, spec))
}

function splitByUnit(pts: RatePoint[]): RatePoint[][] {
  // lines without a unit join only when there is a single unit
  const units = [...new Set(pts.map(p => unitKey(p.unit)).filter((u): u is string => !!u))]
  const parts = units.length <= 1 ? [pts] : [...units.map(u => pts.filter(p => unitKey(p.unit) === u)), pts.filter(p => !unitKey(p.unit))]
  return parts.filter(p => p.length)
}

function rank(part: RatePoint[], latestOnly: boolean, extraKey: (p: RatePoint) => string, label?: string, spec?: string): ItemGroup {
  const priced = part.filter(p => p.rate != null)
  let kept = priced
  if (latestOnly) {
    const by = new Map<string, RatePoint>()
    for (const p of priced) {
      const k = (p.supplier ? p.supplier.trim().toLowerCase() : `#${p.quotationId}`) + '|' + extraKey(p)
      const cur = by.get(k)
      if (!cur || dateKey(p) > dateKey(cur) || (dateKey(p) === dateKey(cur) && p.quotationId > cur.quotationId)) by.set(k, p)
    }
    kept = [...by.values()]
  }
  const useGst = kept.length > 0 && kept.every(p => p.gstPercent != null)
  const entries = kept.map(p => {
    const rate = p.rate!, rateGst = p.gstPercent != null ? rate * (1 + p.gstPercent / 100) : null
    return { point: p, rate, rateGst, value: useGst ? rateGst! : rate, diff: 0, diffPct: 0 }
  }).sort((a, b) => a.value - b.value || dateKey(b.point).localeCompare(dateKey(a.point)))
  const lo = entries[0]?.value ?? 0
  entries.forEach(e => { e.diff = e.value - lo; e.diffPct = lo ? (e.diff / lo) * 100 : 0 })
  const { best, worst } = extremes(entries.map(e => e.value))
  const lead = entries[0]?.point ?? part[0]
  return {
    label: label ?? lead.item, spec: spec ?? [lead.capacity, lead.modelNumber].filter(Boolean).join(' · '),
    unit: entries.find(e => e.point.unit)?.point.unit ?? part.find(p => p.unit)?.unit ?? null,
    entries, useGst, best, worst,
    qtyDiffers: new Set(entries.map(e => e.point.quantity).filter(v => v != null)).size > 1,
    older: priced.length - kept.length, unpriced: part.length - priced.length,
  }
}

/**
 * Groups the matching lines into products (same name and the same capacity numbers) and units, then ranks each group
 * on the rate per unit. Quantities and amounts are shown but never ranked: 3 nos at one rate and 1 nos at another are
 * compared per piece.
 */
export function compareItems(points: RatePoint[], latestOnly: boolean): ItemGroup[] {
  const groups: { pts: RatePoint[]; unpriced: number }[] = []
  const named = (p: RatePoint): Named => ({ itemName: p.item, capacity: p.capacity, modelNumber: p.modelNumber })
  for (const p of points) {
    let gi = -1, best = 0
    groups.forEach((g, i) => {
      const score = Math.max(...g.pts.map(x => sameProduct(named(x), named(p))))
      if (score >= 0.6 && score > best) { best = score; gi = i }
    })
    if (gi < 0) { groups.push({ pts: [], unpriced: 0 }); gi = groups.length - 1 }
    groups[gi].pts.push(p)
  }

  return groups.flatMap(g => splitByUnit(g.pts).map(part => rank(part, latestOnly, () => '')))
    .sort((a, b) => b.entries.length - a.entries.length)
}
