import { useAuth } from '@/auth'
import { API_BASE, useLoad } from '@/services/api'
import { Notice, PageHeader } from '@/components/ui'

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
      <Notice tone="info">The Claude API key lives only on the server. This browser app never holds it.</Notice>
      <div className="card divide-y divide-line">
        {rows.map(([k, v]) => <div key={k} className="flex flex-wrap justify-between gap-2 px-5 py-3 text-sm"><span className="text-mute">{k}</span><span className="text-ink">{v}</span></div>)}
      </div>
    </div>
  )
}
