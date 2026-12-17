import { useState, type CSSProperties, type FormEvent } from 'react'
import { ArrowRight, Eye, EyeOff, Lock, ShieldCheck, User } from 'lucide-react'
import { useAuth } from '@/auth'
import { Notice } from '@/components/ui'
import { ThemeToggle } from '@/theme'

const d = (ms: number) => ({ '--d': `${ms}ms` }) as CSSProperties

function Brand({ dark = false, size = 'h-11 w-11' }: { dark?: boolean; size?: string }) {
  return (
    <div className="flex items-center gap-3">
      <img src="/icon-192.png" alt="" className={`${size} shrink-0 object-contain drop-shadow-[0_6px_14px_rgba(224,7,16,.35)]`} />
      <div className="leading-[1.05]">
        <div className={`font-display text-[15px] font-extrabold uppercase tracking-[.06em] ${dark ? 'text-white' : 'text-ink'}`}>Quotation<br />Library</div>
        <div className="mt-1 font-display text-[9.5px] font-semibold uppercase tracking-[.22em] text-accent">Junior Processing Mill</div>
      </div>
    </div>
  )
}

/** Decorative illustration: a handwritten quotation is scanned, read into fields, and compared per unit. */
function ScanArt() {
  const rows: [string, string][] = [['Supplier', 'Sri Venkateswara'], ['Quotation No.', 'SVE/25/118'], ['Item', '5 Ton Hydraulic Press'], ['Rate', '₹ 2,62,000 / nos'], ['GST', '12%'], ['Grand total', '₹ 2,93,440']]
  return (
    <div className="relative mx-auto h-[340px] w-full max-w-[540px]" aria-hidden="true">
      <div className="absolute left-6 top-6 h-48 w-48 rounded-full bg-accent/20 blur-3xl" style={{ animation: 'drift 9s ease-in-out infinite' }} />
      <div className="absolute bottom-0 right-4 h-52 w-52 rounded-full bg-white/[.04] blur-3xl" style={{ animation: 'drift 11s ease-in-out infinite reverse' }} />

      {/* the notebook page being scanned */}
      <div className="animate-float absolute left-2 top-10 w-[240px] -rotate-3 rounded-lg bg-[#FBFAF6] p-4 shadow-[0_30px_60px_-20px_rgba(0,0,0,.8)] ring-1 ring-black/5">
        <div className="flex items-center justify-between">
          <div className="h-2.5 w-20 rounded bg-[#cfc8b6]" />
          <div className="font-display text-[8px] font-bold uppercase tracking-[.2em] text-[#a39b86]">Quotation</div>
        </div>
        <div className="mt-2 h-1.5 w-28 rounded bg-[#e3ded1]" />
        <div className="mt-3 space-y-1.5 border-t border-dashed border-[#d9d3c4] pt-2.5">
          {[[70, 18], [60, 22], [76, 14], [52, 20]].map(([w, a], i) => (
            <div key={i} className="flex items-center justify-between gap-3">
              <div className="h-1.5 rounded bg-[#e3ded1]" style={{ width: `${w}%` }} />
              <div className="h-1.5 rounded bg-[#d6cfbf]" style={{ width: `${a}%` }} />
            </div>
          ))}
        </div>
        <div className="mt-3 flex justify-end border-t border-dashed border-[#d9d3c4] pt-2.5"><div className="h-2 w-16 rounded bg-accent/70" /></div>
        <div className="mt-4 h-6 w-14 rounded-full border-2 border-[#b9b1a0]/60" />
        <div className="absolute inset-x-2 top-3 h-0.5 rounded bg-accent shadow-[0_0_16px_4px_rgba(224,7,16,.65)]" style={{ ['--scan-to' as string]: '190px', animation: 'scan-page 3.4s ease-in-out infinite' }} />
      </div>

      {/* fields read from it, waiting for a person */}
      <div className="animate-in absolute right-0 top-0 w-[250px] rounded-xl border border-white/10 bg-charcoal-2/95 p-4 shadow-[0_30px_60px_-20px_rgba(0,0,0,.9)] backdrop-blur" style={d(450)}>
        <div className="mb-2 flex items-center gap-2 font-display text-[10px] font-semibold uppercase tracking-[.14em] text-accent-soft">
          <span className="h-2 w-2 shrink-0 rounded-full bg-accent animate-pulse-ring" /> Read by AI · check it
        </div>
        {rows.map(([k, v], i) => (
          <div key={k} className="flex justify-between gap-3 border-t border-white/[.06] py-[5px] text-[11.5px]" style={{ animation: 'reveal .5s both', animationDelay: `${850 + i * 280}ms` }}>
            <span className="text-[#9c978b]">{k}</span><span className={`text-right font-medium ${k === 'Grand total' ? 'text-white' : 'text-[#e9e6df]'}`}>{v}</span>
          </div>
        ))}
      </div>

      {/* the comparison it feeds */}
      <div className="animate-in absolute bottom-0 left-24 flex w-[260px] items-center gap-3 rounded-xl border border-emerald-400/20 bg-[#0f1a15]/95 px-4 py-3 shadow-[0_24px_50px_-20px_rgba(0,0,0,.9)] backdrop-blur" style={d(1100)}>
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-emerald-400/10 font-display text-[11px] font-bold text-emerald-300">#1</span>
        <div className="min-w-0 leading-tight">
          <div className="font-display text-[9.5px] font-semibold uppercase tracking-[.16em] text-emerald-300/80">Lowest per unit</div>
          <div className="mt-0.5 truncate text-[13px] font-semibold text-white">₹ 2,40,000 / nos <span className="font-normal text-[#9c978b]">· Kovai</span></div>
        </div>
      </div>
    </div>
  )
}

const STEPS = ['Photograph', 'AI reads', 'You verify', 'Search & compare']

export default function Login() {
  const { login } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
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
    <div className="grid min-h-full lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden flex-col justify-between gap-8 overflow-hidden border-r border-white/[.06] bg-charcoal px-12 py-10 lg:flex">
        {/* fine grid and a red glow behind the art */}
        <div className="pointer-events-none absolute inset-0 opacity-[.07] [background-image:linear-gradient(rgba(255,255,255,.6)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.6)_1px,transparent_1px)] [background-size:44px_44px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]" />
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-[480px] w-[480px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent/[.07] blur-[90px]" />

        <div className="relative"><Brand dark /></div>
        <div className="relative"><ScanArt /></div>
        <div className="animate-in relative" style={d(200)}>
          <h2 className="font-display text-[34px] font-extrabold uppercase leading-[1.05] tracking-[.01em] text-white">
            Digitize. <span className="text-accent">Analyze.</span><br />Search. Compare.
          </h2>
          <p className="mt-3 max-w-md text-[14px] leading-relaxed text-[#a8a397]">Every quotation notebook page, searchable in seconds. Nothing is trusted until a person verifies it.</p>
          <ol className="mt-6 flex flex-wrap gap-2">
            {STEPS.map((s, i) => (
              <li key={s} className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[.03] py-1.5 pl-1.5 pr-3.5 text-[12px] text-[#d8d4cb]">
                <span className="grid h-5 w-5 place-items-center rounded-full bg-accent/15 font-display text-[9.5px] font-bold text-accent-soft">{i + 1}</span>{s}
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="relative flex flex-col items-center justify-center gap-6 bg-page p-6">
        <ThemeToggle className="absolute right-4 top-4" />
        <div className="lg:hidden"><Brand size="h-12 w-12" /></div>

        <form onSubmit={submit} className="card animate-pop w-full max-w-[400px] p-8">
          <div className="mb-6">
            <div className="mb-4 h-1 w-10 rounded-full bg-accent" />
            <h1 className="text-[22px] text-ink">Welcome back</h1>
            <p className="mt-1 text-sm text-mute">Sign in to your quotation library.</p>
          </div>
          {error && <div className="mb-4"><Notice>{error}</Notice></div>}
          <div className="space-y-4">
            <label className="block">
              <span className="label">Username</span>
              <span className="relative block">
                <User size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-mute" />
                <input className="input pl-10" autoFocus autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} />
              </span>
            </label>
            <label className="block">
              <span className="label">Password</span>
              <span className="relative block">
                <Lock size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-mute" />
                <input className="input px-10" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />
                <button type="button" onClick={() => setShow(s => !s)} aria-label={show ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-md text-mute transition hover:bg-hover hover:text-ink">
                  {show ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </span>
            </label>
          </div>
          <button className="btn-primary group mt-6 w-full py-3" disabled={busy || !username || !password}>
            {busy ? 'Signing in…' : <>Sign in <ArrowRight size={16} className="transition group-hover:translate-x-0.5" /></>}
          </button>
          <p className="mt-6 flex items-center justify-center gap-1.5 border-t border-line pt-5 text-xs text-mute">
            <ShieldCheck size={14} className="text-emerald-600" /> Staff access only · Junior Processing Mill
          </p>
        </form>
        <p className="text-[11px] uppercase tracking-[.18em] text-mute lg:absolute lg:bottom-6">© {new Date().getFullYear()} Junior Processing Mill</p>
      </section>
    </div>
  )
}
