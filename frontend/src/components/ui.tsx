import type { ReactNode } from 'react'
import { X, TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/format'

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3 sm:mb-8">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight text-ink sm:text-[28px] sm:leading-9">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-mute sm:text-[15px]">{subtitle}</p>}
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
  return <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs', t)}>{children}</span>
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div className="card w-full max-w-md rounded-b-none bg-surface p-5 sm:rounded-b-xl" onClick={e => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-semibold text-ink">{title}</h2>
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
      tone === 'warn' ? 'border-amber-400/30 bg-amber-400/5 text-amber-800' : 'border-brand/30 bg-brand/5 text-soft')}>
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
