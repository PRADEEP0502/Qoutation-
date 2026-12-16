import { useState, type CSSProperties, type FormEvent } from 'react'
import { useAuth } from '@/auth'
import { Field, Notice } from '@/components/ui'
import { ThemeToggle } from '@/theme'

const d = (ms: number) => ({ '--d': `${ms}ms` }) as CSSProperties

/** Decorative illustration: a notebook page is scanned and its fields appear as structured data. */
function ScanArt() {
  const rows = [['Supplier', 'SRI VENKATESWARA'], ['Quotation No.', 'SVE/2025/118'], ['Item', '5 Ton Hydraulic Press'], ['Total', '₹ 2,88,200']]
  return (
    <div className="relative mx-auto w-full max-w-md" aria-hidden="true">
      <div className="absolute -left-10 -top-8 h-40 w-40 rounded-full bg-accent/15 blur-3xl" style={{ animation: 'drift 9s ease-in-out infinite' }} />
      <div className="absolute -bottom-10 -right-6 h-48 w-48 rounded-full bg-white/5 blur-3xl" style={{ animation: 'drift 11s ease-in-out infinite reverse' }} />

      {/* the scanned page */}
      <div className="animate-float relative w-64 rounded-xl bg-[#FBFAF6] p-4 shadow-2xl ring-1 ring-white/10">
        <div className="mb-3 h-2.5 w-32 rounded bg-[#d9d4c6]" />
        {[90, 100, 70, 95, 60, 85, 75].map((w, i) => <div key={i} className="mb-2 h-1.5 rounded bg-[#e6e2d6]" style={{ width: `${w}%` }} />)}
        <div className="mt-3 h-1.5 w-1/2 rounded bg-accent/60" />
        <div className="absolute inset-x-3 top-4 h-0.5 rounded bg-accent shadow-[0_0_14px_3px_rgba(224,7,16,.7)]" style={{ animation: 'scan 3.2s ease-in-out infinite' }} />
      </div>

      {/* extracted data card */}
      <div className="animate-in absolute -right-2 top-14 w-60 rounded-xl border border-white/10 bg-charcoal-2/95 p-4 shadow-2xl backdrop-blur" style={d(500)}>
        <div className="mb-2 flex items-center gap-2 text-[11px] uppercase tracking-wide text-accent-soft">
          <span className="h-2 w-2 rounded-full bg-accent animate-pulse-ring" /> Extracted · needs your check
        </div>
        {rows.map(([k, v], i) => (
          <div key={k} className="flex justify-between gap-3 border-t border-white/5 py-1.5 text-xs" style={{ animation: 'reveal .5s both', animationDelay: `${900 + i * 350}ms` }}>
            <span className="text-[#b5b0a4]">{k}</span><span className="text-right font-medium text-white">{v}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function Login() {
  const { login } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true); setError(null)
    try { await login(username.trim(), password) }
    catch (err) { setError(err instanceof Error ? err.message : 'Sign-in failed') }
    finally { setBusy(false) }
  }

  return (
    <div className="grid min-h-full lg:grid-cols-2">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-charcoal p-10 lg:flex">
        <div className="flex items-center gap-3">
          <img src="/logo.png" alt="Junior Processing Mill" className="h-12 w-12 shrink-0 rounded-full bg-white object-contain shadow-card ring-1 ring-white/20" />
          <div className="leading-tight"><div className="font-display text-[15px] font-extrabold uppercase tracking-[.05em] text-white">Junior Processing Mill</div><div className="mt-1 font-display text-[10px] font-semibold uppercase tracking-[.2em] text-[#ff8a80]">AI Quotation Library</div></div>
        </div>
        <ScanArt />
        <div className="animate-in" style={d(200)}>
          <h2 className="text-3xl font-semibold tracking-tight text-white">Digitize. <span className="text-accent">Analyze.</span> Search. Compare.</h2>
          <p className="mt-2 max-w-sm text-sm text-[#b5b0a4]">Every notebook page, searchable in seconds. Nothing is trusted until a person verifies it.</p>
        </div>
      </section>

      <section className="relative grid place-items-center bg-page p-6">
        <ThemeToggle className="absolute right-4 top-4" />
        <form onSubmit={submit} className="card animate-pop w-full max-w-sm space-y-4 p-7">
          <div className="lg:hidden flex items-center gap-3">
            <img src="/logo.png" alt="Junior Processing Mill" className="h-12 w-12 shrink-0 rounded-full bg-white object-contain shadow-card ring-1 ring-white/20" />
            <div className="font-display text-[13px] font-extrabold uppercase tracking-[.08em] text-ink">AI Quotation Library</div>
          </div>
          <div>
            <h1 className="text-xl font-semibold text-ink">Welcome back</h1>
            <p className="text-sm text-mute">Sign in to continue.</p>
          </div>
          {error && <Notice>{error}</Notice>}
          <Field label="Username"><input className="input" autoFocus autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} /></Field>
          <Field label="Password"><input className="input" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
          <button className="btn-primary w-full py-2.5" disabled={busy || !username || !password}>{busy ? 'Signing in…' : 'Sign in'}</button>
        </form>
      </section>
    </div>
  )
}
