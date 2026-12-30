import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Trash2, X } from 'lucide-react'
import { api, type Quotation } from '@/services/api'
import { Notice } from '@/components/ui'

/** Asks before a quotation is deleted. It is only hidden, so it can be restored from Settings. */
export default function DeleteDialog({ q, onClose, onDeleted }: { q: Quotation; onClose: () => void; onDeleted: () => void }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const del = async () => {
    setBusy(true); setErr(null)
    try { await api.deleteQuotation(q.id, reason.trim() || undefined); onDeleted() }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); setBusy(false) }
  }
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="del-title"
      onClick={e => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div className="w-full max-w-md animate-pop rounded-t-2xl border border-line bg-surface shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-red-500/10 text-red-600"><Trash2 size={17} /></span>
            <h2 id="del-title" className="font-semibold text-ink">Delete this quotation?</h2>
          </div>
          <button className="rounded-lg p-1 text-mute hover:bg-hover hover:text-ink" onClick={onClose} disabled={busy} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="space-y-4 px-5 py-4">
          <p className="text-sm text-soft">
            <b className="text-ink">{q.supplierName || 'Unknown supplier'}</b>{q.quotationNo ? ` · ${q.quotationNo}` : ''} · {q.bookNumber}, page {q.pageNumber}
          </p>
          <p className="text-sm text-soft">It will disappear from search, comparison, rate history, reports and Ask AI. The page photo and history are kept, so it can be restored from <b className="text-ink">Settings → Deleted quotations</b>.</p>
          <div>
            <label className="label" htmlFor="del-reason">Reason (optional)</label>
            <input id="del-reason" className="input" maxLength={500} placeholder="e.g. Uploaded twice" value={reason} onChange={e => setReason(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !busy) void del() }} autoFocus />
          </div>
          {err && <Notice tone="warn">{err}</Notice>}
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-5 py-3 pb-[max(.75rem,env(safe-area-inset-bottom))]">
          <button className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-primary bg-red-600 hover:bg-red-700" onClick={() => void del()} disabled={busy}><Trash2 size={15} /> {busy ? 'Deleting…' : 'Delete'}</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
