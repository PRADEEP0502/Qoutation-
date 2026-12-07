import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Camera, Files, RotateCw, UploadCloud } from 'lucide-react'
import { api, useLoad, type JobView, type PageJob } from '@/services/api'
import { Async, Badge, Field, Notice, PageHeader } from '@/components/ui'
import { cn, fmtBytes } from '@/lib/format'
import { compressPhoto } from '@/lib/compress'

type Mode = 'bulk' | 'camera'
interface Item {
  key: string
  name: string
  size: number
  sentSize?: number // after in-browser photo compression
  bookId: number
  mode: Mode
  stage: 'uploading' | 'processing' | 'rejected'
  error?: string
  documentId?: number
  job?: JobView
  pages?: PageJob[]
}

const ACTIVE = new Set(['QUEUED', 'PROCESSING', 'RUNNING', 'PENDING'])
const MAX_MB = 100

export default function UploadPage() {
  const cats = useLoad(() => api.categories(), [])
  const books = useLoad(() => api.books(), [])
  const [params, setParams] = useSearchParams()
  const mode: Mode = params.get('mode') === 'camera' ? 'camera' : 'bulk'
  const [categoryId, setCategoryId] = useState<number | null>(null)
  const [bookId, setBookId] = useState<number | null>(null)
  const [drag, setDrag] = useState(false)
  const [items, setItems] = useState<Item[]>([])
  const input = useRef<HTMLInputElement>(null)

  // preselect from ?book=
  useEffect(() => {
    const b = Number(params.get('book'))
    if (b && books.data) {
      const bk = books.data.find(x => x.id === b)
      if (bk) { setCategoryId(bk.categoryId); setBookId(bk.id) }
    }
  }, [books.data, params])

  const catId = categoryId ?? cats.data?.[0]?.id ?? null
  const catBooks = useMemo(() => (books.data ?? []).filter(b => b.categoryId === catId), [books.data, catId])
  const selectedBook = bookId && catBooks.some(b => b.id === bookId) ? bookId : catBooks[0]?.id ?? null
  const bookLabel = (id: number) => books.data?.find(b => b.id === id)?.bookNumber ?? '—'

  const patch = (key: string, p: Partial<Item>) => setItems(xs => xs.map(x => (x.key === key ? { ...x, ...p } : x)))

  // poll processing status for active items
  const itemsRef = useRef(items); itemsRef.current = items
  useEffect(() => {
    const t = setInterval(async () => {
      for (const it of itemsRef.current) {
        if (it.stage !== 'processing' || !it.documentId) continue
        if (it.job && !ACTIVE.has(it.job.status)) continue
        try { const r = await api.documentProcessing(it.documentId); patch(it.key, { job: r.job, pages: r.pages }) } catch { /* retry next tick */ }
      }
    }, 2500)
    return () => clearInterval(t)
  }, [])

  const handle = (files: FileList | null) => {
    if (!files || !selectedBook) return
    const bid = selectedBook
    Array.from(files).forEach(async (file, i) => {
      const key = `${Date.now()}-${i}-${file.name}`
      setItems(xs => [{ key, name: file.name, size: file.size, bookId: bid, mode, stage: 'uploading' }, ...xs])
      if (file.size > MAX_MB * 1048576) { patch(key, { stage: 'rejected', error: `Larger than ${MAX_MB} MB.` }); return }
      try {
        const toSend = await compressPhoto(file)
        if (toSend !== file) patch(key, { sentSize: toSend.size })
        const r = await api.upload(bid, toSend, mode === 'camera' ? 'CAMERA' : 'BULK')
        patch(key, { stage: 'processing', documentId: r.documentId })
      } catch (e) { patch(key, { stage: 'rejected', error: e instanceof Error ? e.message : String(e) }) }
    })
  }

  const retry = async (it: Item) => {
    try {
      if (it.job) await api.retryJob(it.job.id)
      patch(it.key, { job: it.job && { ...it.job, status: 'QUEUED' } })
    } catch (e) { patch(it.key, { error: e instanceof Error ? e.message : String(e) }) }
  }

  const ready = !!selectedBook

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader title="Upload Quotations" subtitle="Scanned notebook PDFs or phone camera photos." />
      <Async loading={cats.loading || books.loading} error={cats.error || books.error}>
        {!ready && <Notice>Create a category and a quotation book first, then come back to upload.</Notice>}

        <div className="flex w-full rounded-xl border border-line bg-surface p-1 shadow-sm sm:inline-flex sm:w-auto">
          {([['bulk', 'Bulk Upload (PDF)', Files], ['camera', 'Camera Upload', Camera]] as const).map(([m, label, Icon]) => (
            <button key={m} onClick={() => setParams({ mode: m })}
              className={cn('flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition', mode === m ? 'bg-brand text-white' : 'text-soft hover:text-ink')}>
              <Icon size={16} /> {label}
            </button>
          ))}
        </div>

        <div className="card grid gap-4 p-5 sm:grid-cols-2">
          <Field label="Category">
            <select className="input" value={catId ?? ''} onChange={e => { setCategoryId(Number(e.target.value)); setBookId(null) }}>
              {(cats.data ?? []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Notebook">
            <select className="input" value={selectedBook ?? ''} onChange={e => setBookId(Number(e.target.value))}>
              {!catBooks.length && <option value="">No books in this category</option>}
              {catBooks.map(b => <option key={b.id} value={b.id}>{b.bookNumber} · {b.name}</option>)}
            </select>
          </Field>
        </div>

        <div
          onDragOver={e => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)}
          onDrop={e => { e.preventDefault(); setDrag(false); handle(e.dataTransfer.files) }}
          className={cn('flex flex-col items-center gap-3 rounded-xl border-2 border-dashed p-10 text-center transition',
            drag ? 'border-brand bg-brand/5' : 'border-line', !ready && 'opacity-50')}>
          <UploadCloud size={36} className="animate-float text-brand-deep" />
          {mode === 'bulk' ? (
            <>
              <p className="text-ink">Drop scanned PDF files here</p>
              <p className="max-w-md text-sm text-mute">Each page is analysed separately and may hold several quotations. Results are saved as drafts and need your verification.</p>
              <button disabled={!ready} className="btn-primary" onClick={() => { input.current?.removeAttribute('capture'); input.current?.click() }}>Choose PDF / images</button>
            </>
          ) : (
            <>
              <p className="text-ink">Take a photo of the quotation page</p>
              <p className="max-w-md text-sm text-mute">On a phone this opens the camera. Keep the page flat and well lit; the whole page should be visible.</p>
              <div className="flex flex-wrap justify-center gap-2">
                <button disabled={!ready} className="btn-primary" onClick={() => { input.current?.setAttribute('capture', 'environment'); input.current?.click() }}><Camera size={16} /> Open camera</button>
                <button disabled={!ready} className="btn-ghost" onClick={() => { input.current?.removeAttribute('capture'); input.current?.click() }}>Choose from gallery / PDF</button>
              </div>
            </>
          )}
          <input ref={input} type="file" hidden multiple accept="application/pdf,image/jpeg,image/png" onChange={e => { handle(e.target.files); e.target.value = '' }} />
        </div>

        <section className="card">
          <h2 className="border-b border-line px-5 py-3 font-semibold text-ink">This session's uploads</h2>
          {!items.length ? <p className="p-6 text-sm text-mute">Nothing uploaded yet.</p> : (
            <ul className="divide-y divide-line">
              {items.map(it => <Row key={it.key} it={it} bookLabel={bookLabel(it.bookId)} onRetry={() => retry(it)} />)}
            </ul>
          )}
        </section>

        {selectedBook && <NotebookUploads bookId={selectedBook} refreshKey={items.length} />}
      </Async>
    </div>
  )
}

/** Everything already uploaded to the selected notebook, with retry for documents whose pages failed (e.g. the AI service was asleep). */
function NotebookUploads({ bookId, refreshKey }: { bookId: number; refreshKey: number }) {
  const [tick, setTick] = useState(0)
  const docs = useLoad(async () => {
    const list = (await api.documents(bookId)).slice(0, 15)
    return Promise.all(list.map(async d => ({ d, p: await api.documentProcessing(d.id).catch(() => null) })))
  }, [bookId, refreshKey, tick])
  const [busy, setBusy] = useState<number | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  // keep polling while anything is still being analysed
  useEffect(() => {
    if (!docs.data?.some(x => x.p && ACTIVE.has(x.p.job.status))) return
    const t = setTimeout(() => setTick(n => n + 1), 4000)
    return () => clearTimeout(t)
  }, [docs.data])

  const retry = async (jobId: number) => {
    setBusy(jobId); setMsg(null)
    try { await api.retryJob(jobId); setTick(n => n + 1) }
    catch (e) { setMsg(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(null) }
  }

  if (!docs.data?.length) return null
  return (
    <section className="card">
      <h2 className="border-b border-line px-5 py-3 font-semibold text-ink">Uploaded to this notebook</h2>
      {msg && <p className="px-5 pt-3 text-sm text-red-600">{msg}</p>}
      <ul className="divide-y divide-line">
        {docs.data.map(({ d, p }) => {
          const j = p?.job
          const failedPages = p?.pages.filter(x => x.status === 'FAILED') ?? []
          const active = !!j && ACTIVE.has(j.status)
          return (
            <li key={d.id} className="px-5 py-3">
              <div className="flex items-center gap-3">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded bg-sunken text-xs text-mute">{d.kind === 'PDF' ? 'PDF' : 'IMG'}</div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-ink">{d.filename}</div>
                  <div className="text-xs text-mute">{fmtBytes(d.sizeBytes)} · {d.pageCount || '?'} page(s) · {d.source.toLowerCase()}</div>
                </div>
                {!j ? <Badge>Unknown</Badge>
                  : active ? <Badge>Analysing…</Badge>
                  : failedPages.length ? <Badge tone="bad">{failedPages.length} page(s) failed</Badge>
                  : j.status === 'FAILED' ? <Badge tone="bad">Failed</Badge>
                  : <Badge tone="ok">Done</Badge>}
                {j && !active && (failedPages.length > 0 || j.status === 'FAILED') &&
                  <button className="btn-ghost px-2.5 py-1 text-xs" disabled={busy === j.id} onClick={() => retry(j.id)}><RotateCw size={13} /> Retry</button>}
              </div>
              {failedPages.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-xs text-red-600">
                  {failedPages.map(x => <li key={x.id}>Page {x.pageNumber}: {x.error || 'failed'}</li>)}
                </ul>
              )}
              {j?.status === 'FAILED' && !failedPages.length && j.error && <p className="mt-2 text-xs text-red-600">{j.error}</p>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Row({ it, bookLabel, onRetry }: { it: Item; bookLabel: string; onRetry: () => void }) {
  const j = it.job
  const total = j?.totalPages ?? 0
  const done = (j?.processedPages ?? 0) + (j?.failedPages ?? 0)
  const finished = j && !ACTIVE.has(j.status)
  let badge: JSX.Element
  if (it.stage === 'uploading') badge = <Badge>Uploading…</Badge>
  else if (it.stage === 'rejected') badge = <Badge tone="bad">Rejected</Badge>
  else if (!j) badge = <Badge>Queued</Badge>
  else if (!finished) badge = <Badge>Analysing {total ? `${done}/${total}` : '…'}</Badge>
  else if (j.failedPages > 0) badge = <Badge tone="warn">{j.failedPages} page(s) failed</Badge>
  else badge = <Badge tone="ok">Ready for review</Badge>

  return (
    <li className="px-5 py-3">
      <div className="flex items-center gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded bg-sunken text-xs text-mute">{it.name.toLowerCase().endsWith('.pdf') ? 'PDF' : 'IMG'}</div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm text-ink">{it.name}</div>
          <div className="text-xs text-mute">{fmtBytes(it.size)}{it.sentSize !== undefined && <> → <span className="text-emerald-700">{fmtBytes(it.sentSize)}</span></>} · {bookLabel} · {it.mode}</div>
          {it.error && <div className="text-xs text-red-600">{it.error}</div>}
          {j?.error && <div className="text-xs text-red-600">{j.error}</div>}
        </div>
        {badge}
        {finished && j.failedPages > 0 && <button className="btn-ghost px-2.5 py-1 text-xs" onClick={onRetry}><RotateCw size={13} /> Retry failed</button>}
        {finished && j.processedPages > 0 && <Link to="/review" className="btn-ghost px-2.5 py-1 text-xs">Review</Link>}
      </div>
      {j && total > 0 && !finished && (
        <div className="mt-2 h-1.5 overflow-hidden rounded bg-line"><div className="h-full bg-brand transition-all" style={{ width: `${(done / total) * 100}%` }} /></div>
      )}
      {it.pages?.some(p => p.status === 'FAILED') && (
        <ul className="mt-2 space-y-0.5 text-xs text-red-600">
          {it.pages.filter(p => p.status === 'FAILED').map(p => <li key={p.id}>Page {p.pageNumber}: {p.error || 'failed'}</li>)}
        </ul>
      )}
    </li>
  )
}
