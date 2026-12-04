import { Link } from 'react-router-dom'
import { BookOpen, Layers, FileText, CloudUpload, Search, Scale, FileBarChart, ArrowRight, TriangleAlert } from 'lucide-react'
import { api, useLoad } from '@/services/api'
import { Async, PageHeader, StatusBadge } from '@/components/ui'
import { fmtDate, inr } from '@/lib/format'
import { useCountUp, useMounted } from '@/lib/anim'

function Num({ v }: { v: number }) { return <>{useCountUp(v).toLocaleString('en-IN')}</> }

export default function Dashboard() {
  const mounted = useMounted()
  const { data: d, error, loading } = useLoad(() => api.dashboard(), [])
  if (!d) return <div className="mx-auto max-w-7xl"><PageHeader title="JPM AI Quotation Library" subtitle="Digitize · Analyze · Search · Compare" /><Async loading={loading} error={error}>{null}</Async></div>

  const total = d.totalQuotations
  const review = d.pendingVerification
  const verified = Math.max(0, total - review)
  const pct = total ? Math.round((verified / total) * 100) : 0
  const R = 44, C = 2 * Math.PI * R

  const stats = [
    { label: 'Books', value: d.totalBooks, icon: BookOpen },
    { label: 'Categories', value: d.totalCategories, icon: Layers },
    { label: 'Quotations', value: d.totalQuotations, icon: FileText },
    { label: 'Uploads (7 days)', value: d.recentUploads, icon: CloudUpload },
  ]

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader title="JPM AI Quotation Library" subtitle="Digitize · Analyze · Search · Compare" />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map((s, i) => (
          <div key={s.label} className="card card-hover animate-in p-4 sm:flex sm:items-center sm:gap-4 sm:p-5" style={{ '--d': `${i * 70}ms` } as React.CSSProperties}>
            <div className="mb-3 grid h-9 w-9 place-items-center rounded-xl bg-brand/10 text-brand-deep sm:mb-0 sm:h-12 sm:w-12"><s.icon size={20} /></div>
            <div className="flex min-w-0 flex-col">
              <div className="order-1 text-[28px] font-semibold leading-none tabular-nums text-ink sm:order-2 sm:text-2xl"><Num v={s.value} /></div>
              <div className="order-2 mt-2 truncate text-xs text-mute sm:order-1 sm:mt-0">{s.label}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <section className="card animate-in p-5 lg:col-span-3" style={{ '--d': '250ms' } as React.CSSProperties}>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-semibold text-ink">Categories</h2>
            <Link to="/categories" className="flex items-center gap-1 text-xs text-brand-deep">View all <ArrowRight size={12} /></Link>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {!d.categories.length && <p className="col-span-full text-sm text-mute">No categories yet.</p>}
            {d.categories.map(c => {
              const b = c.books, q = c.quotations
              return (
                <Link key={c.id} to={`/search?cat=${c.id}`} className="card-hover rounded-lg border border-line bg-surface p-3">
                  <div className="font-medium text-ink">{c.name}</div>
                  <div className="mt-1 text-xs text-mute">{b} Books · {q} Quotes</div>
                </Link>
              )
            })}
          </div>
        </section>

        <section className="card animate-in p-5 lg:col-span-2" style={{ '--d': '320ms' } as React.CSSProperties}>
          <h2 className="mb-4 font-semibold text-ink">AI Processing Status</h2>
          <div className="flex items-center gap-5">
            <svg viewBox="0 0 110 110" className="h-28 w-28 shrink-0 -rotate-90" role="img" aria-label={`${pct}% verified`}>
              <circle cx="55" cy="55" r={R} fill="none" className="stroke-line" strokeWidth="10" />
              <circle cx="55" cy="55" r={R} fill="none" stroke="#E00710" strokeWidth="10" strokeLinecap="round"
                strokeDasharray={C} strokeDashoffset={mounted ? C * (1 - pct / 100) : C} style={{ transition: 'stroke-dashoffset 1.1s cubic-bezier(.2,.7,.2,1) .2s' }} />
              <text x="55" y="55" transform="rotate(90 55 55)" textAnchor="middle" dominantBaseline="central" className="fill-ink" fontSize="20" fontWeight="600">{pct}%</text>
            </svg>
            <div className="space-y-2 text-sm">
              <div><span className="text-mute">Verified </span><b className="text-ink">{verified}</b></div>
              <div className="flex items-center gap-1"><TriangleAlert size={14} className="text-amber-700" /><span className="text-mute">Needs review </span><b className="text-amber-700">{review}</b></div>
              <div><span className="text-mute">Pages pending AI </span><b className="text-ink">{d.ai.pagesPending}</b></div>
            </div>
          </div>
          <p className="mt-4 text-xs text-mute">{d.ai.pagesProcessed} pages processed · {d.ai.successfullyExtracted} extracted · {d.ai.failedPages} failed.</p>
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <section className="card animate-in p-5 lg:col-span-3" style={{ '--d': '380ms' } as React.CSSProperties}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold text-ink">Recently Uploaded Quotations</h2>
            <Link to="/search" className="flex items-center gap-1 text-xs text-brand-deep">View all <ArrowRight size={12} /></Link>
          </div>
          {!d.recentQuotations.length && <p className="py-6 text-sm text-mute">No quotations yet. Upload a notebook to begin.</p>}
          <ul className="divide-y divide-line">
            {d.recentQuotations.map((q, i) => (
              <li key={q.id} className="animate-in flex items-center justify-between gap-3 py-3" style={{ '--d': `${350 + i * 50}ms` } as React.CSSProperties}>
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-ink">{q.item ?? 'Item not recorded'} — {q.supplier ?? 'Unknown supplier'}</div>
                  <div className="text-xs text-mute">{fmtDate(q.quotationDate)} · {q.category} · {q.bookName}</div>
                </div>
                <div className="flex items-center gap-3">
                  {q.status !== 'VERIFIED' && <StatusBadge status={q.status} />}
                  <span className="hidden whitespace-nowrap text-sm font-semibold text-ink sm:block">{inr(q.amount)}</span>
                  <Link to={`/quotations/${q.id}`} className="btn-ghost px-3 py-1 text-xs">{q.status === 'VERIFIED' ? 'View' : 'Review'}</Link>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="card animate-in p-5 lg:col-span-2" style={{ '--d': '440ms' } as React.CSSProperties}>
          <h2 className="mb-4 font-semibold text-ink">Quick Actions</h2>
          <div className="grid grid-cols-2 gap-3">
            {[
              { to: '/upload', label: 'Upload Quotation', icon: CloudUpload, primary: true },
              { to: '/review', label: `Review (${review})`, icon: TriangleAlert },
              { to: '/search', label: 'Search Quotation', icon: Search },
              { to: '/compare', label: 'Rate Comparison', icon: Scale },
              { to: '/reports', label: 'View Reports', icon: FileBarChart },
            ].map(a => (
              <Link key={a.to} to={a.to}
                className={a.primary ? 'btn-primary flex-col py-5' : 'btn-ghost flex-col py-5'}>
                <a.icon size={22} /> <span className="text-center text-xs">{a.label}</span>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
