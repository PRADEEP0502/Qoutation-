import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api, useLoad } from '@/services/api'
import { Async, DocTypeBadge, Empty, PageHeader, StatusBadge } from '@/components/ui'
import { fmtDate, inr } from '@/lib/format'

const TABS = [['NEEDS_REVIEW', 'Needs review', 'Review'], ['DRAFT', 'Drafts', 'Drafts'], ['VERIFIED', 'Verified', 'Verified'], ['REJECTED', 'Rejected', 'Rejected']] as const

export default function ReviewQueue() {
  const [status, setStatus] = useState<string>('NEEDS_REVIEW')
  const [page, setPage] = useState(0)
  const r = useLoad(() => api.quotations({ status, page, size: 20 }), [status, page])
  const d = r.data

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Review Queue" subtitle="AI results are drafts. Open each one, compare it with the original page, then approve." />
      <div className="mb-5 grid w-full grid-cols-4 rounded-xl border border-line bg-surface p-1 shadow-sm sm:inline-flex sm:w-auto">
        {TABS.map(([s, label, short]) => (
          <button key={s} onClick={() => { setStatus(s); setPage(0) }}
            className={`whitespace-nowrap rounded-lg px-1 py-2 text-[13px] font-medium transition sm:px-4 sm:text-sm ${status === s ? 'bg-brand text-white' : 'text-soft hover:text-ink'}`}><span className="sm:hidden">{short}</span><span className="hidden sm:inline">{label}</span></button>
        ))}
      </div>

      <Async loading={r.loading && !d} error={r.error}>
        {d && (!d.content.length ? <Empty>Nothing here.</Empty> : (
          <>
          <ul className="space-y-3 md:hidden">
            {d.content.map(q => (
              <li key={q.id}>
                <Link to={`/quotations/${q.id}`} className="card card-hover block p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 font-medium text-ink">{q.items[0]?.itemName ?? <span className="italic text-amber-700">Item not captured</span>}{q.items.length > 1 && <span className="text-xs text-mute"> +{q.items.length - 1}</span>}</div>
                    <DocTypeBadge type={q.docType} />
                    <StatusBadge status={q.status} />
                  </div>
                  <div className="mt-1 text-sm text-soft">{q.supplierName ?? 'Unknown supplier'}</div>
                  <div className="mt-2 flex items-center justify-between text-xs text-mute">
                    <span>{fmtDate(q.quotationDate)} · {q.bookNumber} · p.{q.pageNumber}</span>
                    <span className="text-sm font-semibold text-ink">{inr(q.grandTotal ?? q.basicAmount)}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full min-w-[760px]">
              <thead className="border-b border-line"><tr>
                <th className="th">Item</th><th className="th">Supplier</th><th className="th">Date</th><th className="th">Source</th><th className="th">Total</th><th className="th">Status</th><th className="th" />
              </tr></thead>
              <tbody className="divide-y divide-line">
                {d.content.map(q => (
                  <tr key={q.id} className="hover:bg-hover">
                    <td className="td text-ink">{q.items[0]?.itemName ?? <span className="italic text-amber-700">not captured</span>}{q.items.length > 1 && <span className="text-xs text-mute"> +{q.items.length - 1}</span>}</td>
                    <td className="td">{q.supplierName ?? '—'}</td>
                    <td className="td">{fmtDate(q.quotationDate)}</td>
                    <td className="td text-xs text-mute">{q.bookNumber} · p.{q.pageNumber}</td>
                    <td className="td">{inr(q.grandTotal ?? q.basicAmount)}</td>
                    <td className="td"><span className="flex flex-wrap gap-1"><DocTypeBadge type={q.docType} /><StatusBadge status={q.status} /></span></td>
                    <td className="td text-right"><Link to={`/quotations/${q.id}`} className="btn-ghost px-3 py-1 text-xs">{q.status === 'VERIFIED' || q.status === 'REJECTED' ? 'Open' : 'Review'}</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {d.totalPages > 1 && (
              <div className="flex items-center justify-center gap-3 border-t border-line p-3 text-sm">
                <button className="btn-ghost" disabled={page <= 0} onClick={() => setPage(page - 1)}>Previous</button>
                <span className="text-mute">Page {page + 1} of {d.totalPages} · {d.totalElements} records</span>
                <button className="btn-ghost" disabled={page + 1 >= d.totalPages} onClick={() => setPage(page + 1)}>Next</button>
              </div>
            )}
          </div>
          </>
        ))}
      </Async>
    </div>
  )
}
