import { useEffect, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { useServerState } from '@/services/api'

/** Shown while the sleeping free-tier backend starts up; requests made meanwhile wait and then continue on their own. */
export default function WakeBanner() {
  const { state, since } = useServerState()
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (state !== 'waking') return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [state])
  if (state !== 'waking') return null
  const secs = Math.max(0, Math.round((now - since) / 1000))
  return (
    <div role="status" aria-live="polite"
      className="fixed inset-x-0 top-3 z-[100] mx-auto flex w-fit max-w-[calc(100%-1.5rem)] animate-fade items-center gap-3 rounded-full border border-line bg-surface/95 px-4 py-2 text-sm text-ink shadow-lg backdrop-blur">
      <LoaderCircle className="h-4 w-4 shrink-0 animate-spin text-accent" />
      <span>
        Starting the server… <span className="text-mute">usually about a minute ({secs}s)</span>
      </span>
    </div>
  )
}
