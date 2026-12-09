import { useState, type FormEvent } from 'react'
import { Eye, EyeOff, KeyRound } from 'lucide-react'
import { useAuth } from '@/auth'
import { API_BASE, api, useLoad } from '@/services/api'
import { Notice, PageHeader } from '@/components/ui'

function ChangePassword({ username }: { username: string }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'info' | 'warn'; text: string } | null>(null)

  // Same rules as the server, shown before sending.
  const problem =
    !next ? null
      : next.length < 10 ? 'Use at least 10 characters.'
        : username && next.toLowerCase().includes(username.toLowerCase()) ? 'Do not include your username.'
          : next === current ? 'Choose a password different from the current one.'
            : again && again !== next ? 'The two new passwords do not match.'
              : null
  const ready = current && next && again === next && !problem

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!ready) return
    setBusy(true); setMsg(null)
    try {
      await api.changePassword(current, next)
      setCurrent(''); setNext(''); setAgain('')
      setMsg({ tone: 'info', text: 'Password changed. Use the new password the next time you sign in.' })
    } catch (err) {
      setMsg({ tone: 'warn', text: err instanceof Error ? err.message : String(err) })
    } finally { setBusy(false) }
  }

  const type = show ? 'text' : 'password'
  return (
    <form className="card space-y-4 p-5" onSubmit={e => void submit(e)}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold text-ink"><KeyRound size={17} /> Change password</h2>
        <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setShow(s => !s)} aria-pressed={show}>
          {show ? <EyeOff size={14} /> : <Eye size={14} />} {show ? 'Hide' : 'Show'}
        </button>
      </div>
      <div>
        <label className="label" htmlFor="pw-current">Current password</label>
        <input id="pw-current" className="input" type={type} autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="pw-new">New password</label>
          <input id="pw-new" className="input" type={type} autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="pw-again">New password again</label>
          <input id="pw-again" className="input" type={type} autoComplete="new-password" value={again} onChange={e => setAgain(e.target.value)} />
        </div>
      </div>
      <p className={problem ? 'text-sm text-red-600' : 'text-xs text-mute'}>{problem ?? 'At least 10 characters. A short sentence you can remember works well.'}</p>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className="flex justify-end">
        <button className="btn-primary" disabled={!ready || busy}>{busy ? 'Saving…' : 'Change password'}</button>
      </div>
    </form>
  )
}

export default function SettingsPage() {
  const { me } = useAuth()
  const health = useLoad(async () => {
    const r = await fetch(`${API_BASE}/actuator/health`)
    return r.ok ? 'Up' : `Responded ${r.status}`
  }, [])
  const rows: [string, string][] = [
    ['Signed in as', `${me?.fullName ?? ''} (${me?.username})`],
    ['Roles', me?.roles.join(', ') ?? ''],
    ['Backend API', API_BASE || 'Same origin (/api)'],
    ['Backend health', health.error ? 'Unreachable' : health.data ?? 'Checking…'],
  ]
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Settings" subtitle="Account and connection status." />
      <div className="card divide-y divide-line">
        {rows.map(([k, v]) => <div key={k} className="flex flex-wrap justify-between gap-2 px-5 py-3 text-sm"><span className="text-mute">{k}</span><span className="text-ink">{v}</span></div>)}
      </div>
      {me && <ChangePassword username={me.username} />}
      <Notice tone="info">The AI service keys live only on the server. This browser app never holds them.</Notice>
    </div>
  )
}
