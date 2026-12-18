import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Camera, Files, Layers, RotateCw, UploadCloud, X } from 'lucide-react'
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
const MAX_GROUP = 10

export default function UploadPage() {
  const cats = useLoad(() => api.categories(), [])
  const books = useLoad(() => api.books(), [])
  const [params, setParams] = useSearchParams()
  const mode: Mode = params.get('mode') === 'camera' ? 'camera' : 'bulk'
  const [categoryId, setCategoryId] = useState<number | null>(null)
  const [bookId, setBookId] = useState<number | null>(null)
  const [drag, setDrag] = useState(false)
  const [items, setItems] = useState<Item[]>([])
  const [together, setTogether] = useState(false)   // the next photos are the pages of ONE quotation
  const [tray, setTray] = useState<File[]>([])
  const [trayMsg, setTrayMsg] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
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
    if (together) { addToTray(Array.from(files)); return }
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

  const addToTray = (files: File[]) => {
    const photos = files.filter(f => /^image\/(jpeg|png)$/.test(f.type) || /\.(jpe?g|png)$/i.test(f.name))
    const skipped = files.length - photos.length
    setTray(t => {
      const next = [...t, ...photos].slice(0, MAX_GROUP)
      setTrayMsg(skipped ? 'Only photos can be joined into one quotation. Upload PDFs with the option switched off.'
        : t.length + photos.length > MAX_GROUP ? `At most ${MAX_GROUP} photos can be joined.` : null)
      return next
    })
  }

  const sendTray = async () => {
    if (!selectedBook || tray.length < 2) return
    const bid = selectedBook, files = tray, n = files.length
    const keys = files.map((f, i) => `${Date.now()}-g${i}-${f.name}`)
    setItems(xs => [...files.map((f, i) => ({ key: keys[i], name: `${f.name} · page ${i + 1} of ${n}, one quotation`, size: f.size, bookId: bid, mode, stage: 'uploading' as const })).reverse(), ...xs])
    setSending(true)
    try {
      if (files.some(f => f.size > MAX_MB * 1048576)) throw new Error(`A photo is larger than ${MAX_MB} MB.`)
      const sent = await Promise.all(files.map(f => compressPhoto(f)))
      const r = await api.uploadGroup(bid, sent, mode === 'camera' ? 'CAMERA' : 'BULK')
      r.forEach((d, i) => patch(keys[i], { stage: 'processing', documentId: d.documentId, sentSize: sent[i] !== files[i] ? sent[i].size : undefined }))
      setTray([]); setTrayMsg(null)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      keys.forEach(k => patch(k, { stage: 'rejected', error: msg }))
      setTrayMsg(msg)
    } finally { setSending(false) }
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

        <label className={cn('card flex cursor-pointer items-start gap-3 p-4 transition', together && 'border-brand/50 bg-brand/5')}>
          <input type="checkbox" className="mt-1 h-4 w-4 accent-[#E00710]" checked={together}
            onChange={e => { setTogether(e.target.checked); if (!e.target.checked) { setTray([]); setTrayMsg(null) } }} />
          <span>
            <span className="flex items-center gap-2 font-medium text-ink"><Layers size={16} className="text-brand" /> One quotation on two or more pages</span>
            <span className="mt-0.5 block text-sm text-mute">Tick this, then add a photo of each page in order. They are uploaded together and joined into one quotation, with every page kept for checking.</span>
          </span>
        </label>

        {together && (
          <section className="card p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="font-semibold text-ink">Pages of this quotation</h2>
              <span className="text-xs text-mute">{tray.length} of {MAX_GROUP} max</span>
            </div>
            {!tray.length ? <p className="text-sm text-mute">No pages yet. Add page 1 below.</p> : (
              <ol className="space-y-2">
                {tray.map((f, i) => (
                  <li key={i + f.name} className="flex items-center gap-3 rounded-lg border border-line px-3 py-2 text-sm">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand text-xs font-semibold text-white">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate text-ink">{f.name}</span>
                    <span className="shrink-0 text-xs text-mute">{fmtBytes(f.size)}</span>
                    <button className="shrink-0 rounded p-1 text-mute hover:text-brand-deep" aria-label={`Remove page ${i + 1}`}
                      onClick={() => setTray(t => t.filter((_, j) => j !== i))}><X size={15} /></button>
                  </li>
                ))}
              </ol>
            )}
            {trayMsg && <p className="mt-2 text-sm text-amber-700">{trayMsg}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="btn-primary" disabled={tray.length < 2 || sending || !ready} onClick={() => void sendTray()}>
                <UploadCloud size={16} /> {sending ? 'Uploading…' : tray.length < 2 ? 'Add at least 2 pages' : `Upload ${tray.length} pages as one quotation`}
              </button>
              {tray.length > 0 && <button className="btn-ghost" disabled={sending} onClick={() => { setTray([]); setTrayMsg(null) }}>Clear</button>}
            </div>
          </section>
        )}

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
              <button disabled={!ready} className="btn-primary" onClick={() => { input.current?.removeAttribute('capture'); input.current?.click() }}>{together ? `Add page ${tray.length + 1} photo` : 'Choose PDF / images'}</button>
            </>
          ) : (
            <>
              <p className="text-ink">Take a photo of the quotation page</p>
              <p className="max-w-md text-sm text-mute">On a phone this opens the camera. Keep the page flat and well lit; the whole page should be visible.</p>
              <div className="flex flex-wrap justify-center gap-2">
                <button disabled={!ready} className="btn-primary" onClick={() => { input.current?.setAttribute('capture', 'environment'); input.current?.click() }}><Camera size={16} /> {together ? `Photo of page ${tray.length + 1}` : 'Open camera'}</button>
                <button disabled={!ready} className="btn-ghost" onClick={() => { input.current?.removeAttribute('capture'); input.current?.click() }}>Choose from gallery / PDF</button>
              </div>
            </>
          )}
          <input ref={input} type="file" hidden multiple accept={together ? 'image/jpeg,image/png' : 'application/pdf,image/jpeg,image/png'} onChange={e => { handle(e.target.files); e.target.value = '' }} />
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
              {p && <NothingFound pages={p.pages} />}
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
      {it.pages && <NothingFound pages={it.pages} />}
      {it.pages?.some(p => p.status === 'FAILED') && (
        <ul className="mt-2 space-y-0.5 text-xs text-red-600">
          {it.pages.filter(p => p.status === 'FAILED').map(p => <li key={p.id}>Page {p.pageNumber}: {p.error || 'failed'}</li>)}
        </ul>
      )}
    </li>
  )
}

/** Pages that were read but had no quotation or bill on them: shows the AI's reason and lets the page be read again. */
function NothingFound({ pages }: { pages: PageJob[] }) {
  const empty = pages.filter(p => p.status === 'EXTRACTED' && p.error)
  const [sent, setSent] = useState<Set<number>>(new Set())
  if (!empty.length) return null
  const again = async (id: number) => {
    try { await api.retryPage(id); setSent(s => new Set(s).add(id)) } catch (e) { alert(e instanceof Error ? e.message : String(e)) }
  }
  return (
    <ul className="mt-2 space-y-1.5">
      {empty.map(p => (
        <li key={p.id} className="flex items-start gap-2 rounded-lg border border-amber-400/30 bg-amber-400/5 px-3 py-2 text-xs text-amber-800">
          <span className="flex-1">Page {p.pageNumber}: {p.error}</span>
          {sent.has(p.id) ? <span className="whitespace-nowrap text-mute">Reading again… check the Review Queue soon</span>
            : <button className="btn-ghost whitespace-nowrap px-2 py-0.5 text-[11px]" onClick={() => void again(p.id)}><RotateCw size={12} /> Read again</button>}
        </li>
      ))}
    </ul>
  )
}
