import type { ReactNode } from 'react'
import { X, TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/format'

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3 border-b border-line pb-5 sm:mb-8">
      <div className="min-w-0">
        <div className="mb-2.5 flex items-center gap-2"><span className="h-[3px] w-8 rounded-full bg-brand" /><span className="h-[3px] w-2 rounded-full bg-brand/40" /></div>
        <h1 className="break-words text-[24px] text-ink sm:text-[34px] sm:leading-[1.05]">{title}</h1>
        {subtitle && <p className="mt-2 max-w-2xl text-sm text-mute sm:text-[15px]">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'ok' | 'warn' | 'bad'; children: ReactNode }) {
  const t = {
    neutral: 'border-line text-soft',
    ok: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700',
    warn: 'border-amber-400/40 bg-amber-400/10 text-amber-700',
    bad: 'border-red-400/40 bg-red-400/10 text-red-600',
  }[tone]
  return <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[.06em]', t)}>{children}</span>
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div className="card w-full max-w-md rounded-b-none bg-surface p-5 sm:rounded-b-xl" onClick={e => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[15px] text-ink">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="text-mute hover:text-ink"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Notice({ children, tone = 'warn' }: { children: ReactNode; tone?: 'warn' | 'info' }) {
  return (
    <div className={cn('flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm',
      tone === 'warn' ? 'border-amber-400/30 bg-amber-400/5 text-amber-800' : 'border-line bg-sunken/50 text-soft')}>
      <TriangleAlert size={16} className="mt-0.5 shrink-0" />
      <div>{children}</div>
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="animate-pop rounded-xl border border-dashed border-line bg-surface/60 p-10 text-center text-sm text-mute">{children}</div>
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block"><span className="label">{label}</span>{children}</label>
}

export const DOC_TYPES = [['QUOTATION', 'Quotation'], ['INVOICE', 'Invoice / bill'], ['PROFORMA', 'Proforma invoice'], ['ESTIMATE', 'Estimate'], ['OTHER', 'Other']] as const
export const docTypeLabel = (t: string | null | undefined) => DOC_TYPES.find(([k]) => k === t)?.[1] ?? 'Quotation'

/** Marks bills (invoice, proforma, estimate). Plain quotations show nothing, to keep lists quiet. */
export function DocTypeBadge({ type }: { type: string | null | undefined }) {
  if (!type || type === 'QUOTATION') return null
  return <span className="inline-flex items-center whitespace-nowrap rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[.06em] text-sky-700 dark:text-sky-300">{type === 'INVOICE' ? 'Invoice' : docTypeLabel(type)}</span>
}

export function StatusBadge({ status }: { status: string }) {
  const m: Record<string, ['neutral' | 'ok' | 'warn' | 'bad', string]> = {
    VERIFIED: ['ok', 'Verified'], DRAFT: ['warn', 'Draft'], NEEDS_REVIEW: ['warn', 'Needs review'], REJECTED: ['bad', 'Rejected'],
  }
  const [tone, label] = m[status] ?? ['neutral', status]
  return <Badge tone={tone}>{label}</Badge>
}

/** Renders loading / error states; children only when data is present. */
export function Async({ loading, error, children }: { loading: boolean; error: string | null; children: ReactNode }) {
  if (error) return <Notice>{error}</Notice>
  if (loading) return <div className="space-y-3 py-2" aria-busy="true" aria-label="Loading"><div className="skeleton h-24" /><div className="skeleton h-24" /><div className="skeleton h-24" /></div>
  return <>{children}</>
}
