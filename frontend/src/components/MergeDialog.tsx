import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Merge, X } from 'lucide-react'
import { api, useLoad, type Quotation } from '@/services/api'
import { Notice, StatusBadge } from '@/components/ui'
import { cn, inr } from '@/lib/format'

const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * Picks another quotation from the same notebook to append to this one: typically the next page of a quotation
 * that was photographed as a separate upload. Likely matches (same quotation number, then same supplier) come first.
 */
export default function MergeDialog({ target, onClose, onMerged }: { target: Quotation; onClose: () => void; onMerged: (q: Quotation) => void }) {
  const { data, loading, error } = useLoad(() => api.quotations({ bookId: target.bookId, size: 200 }), [target.bookId])
  const [picked, setPicked] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const candidates = useMemo(() => {
    const rank = (q: Quotation) =>
      (target.quotationNo && norm(q.quotationNo) === norm(target.quotationNo) ? 0 : 2) +
      (target.supplierName && norm(q.supplierName) === norm(target.supplierName) ? 0 : 1)
    return (data?.content ?? [])
      .filter(q => q.id !== target.id && q.status !== 'REJECTED')
      .sort((a, b) => rank(a) - rank(b) || a.id - b.id)
      .map(q => ({ q, likely: rank(q) < 3 }))
  }, [data, target])

  const merge = async () => {
    if (picked == null) return
    setBusy(true); setErr(null)
    try { onMerged(await api.merge(target.id, picked, target.version)) }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); setBusy(false) }
  }

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="merge-title"
      onClick={e => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div className="flex max-h-[90vh] w-full max-w-2xl animate-pop flex-col rounded-t-2xl border border-line bg-surface shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h2 id="merge-title" className="text-base font-semibold text-ink">Merge another quotation into this one</h2>
            <p className="mt-0.5 text-sm text-mute">Use this when one quotation was saved more than once, for example its pages were uploaded as separate photos.</p>
          </div>
          <button className="btn-ghost p-1.5" aria-label="Close" disabled={busy} onClick={onClose}><X size={16} /></button>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto px-5 py-4">
          {loading && <p className="text-sm text-mute">Loading quotations from this notebook…</p>}
          {error && <Notice tone="warn">{error}</Notice>}
          {!loading && !error && !candidates.length && <p className="text-sm text-mute">There are no other quotations in this notebook to merge.</p>}
          {candidates.map(({ q, likely }) => (
            <label key={q.id} className={cn('flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors',
              picked === q.id ? 'border-ink bg-hover' : 'border-line hover:bg-hover')}>
              <input type="radio" name="merge" className="mt-1" checked={picked === q.id} onChange={() => setPicked(q.id)} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-ink">{q.supplierName || 'Unknown supplier'}</span>
                  <StatusBadge status={q.status} />
                  {likely && <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[11px] font-medium text-accent">Likely match</span>}
                </div>
                <div className="mt-0.5 truncate text-[13px] text-soft">
                  #{q.id} · {q.quotationNo || 'No quotation no.'} · {q.items.length} item{q.items.length === 1 ? '' : 's'} · {q.grandTotal != null ? inr(q.grandTotal) : 'no total'}
                </div>
                <div className="truncate text-xs text-mute">{q.documentName} · page {q.pageNumber}{q.items[0]?.itemName ? ` · ${q.items[0].itemName}` : ''}</div>
              </div>
            </label>
          ))}
        </div>

        <div className="space-y-3 border-t border-line px-5 py-4">
          <ul className="list-disc space-y-0.5 pl-5 text-xs text-soft">
            <li>Its items are added after this quotation's items, and its page can be viewed here.</li>
            <li>Empty fields here are filled from it; the larger grand total is kept.</li>
            <li>It is marked <b>Rejected</b> with a note, not deleted, and this quotation goes back to <b>Needs review</b>.</li>
          </ul>
          {err && <Notice tone="warn">{err}</Notice>}
          <div className="flex justify-end gap-2">
            <button className="btn-ghost" disabled={busy} onClick={onClose}>Cancel</button>
            <button className="btn-primary" disabled={picked == null || busy} onClick={() => void merge()}>
              <Merge size={16} /> {busy ? 'Merging…' : picked != null ? `Merge #${picked} into #${target.id}` : 'Choose a quotation'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
