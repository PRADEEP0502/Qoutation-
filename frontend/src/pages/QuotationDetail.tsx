import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, Download, FileImage, FileWarning, Merge, Plus, RotateCw, Save, Scale, Trash2, TriangleAlert, XCircle, ZoomIn, ZoomOut } from 'lucide-react'
import { api, downloadFile, useAuthBlob, useLoad, type FieldMetaEntry, type Item, type MergedPage, type Quotation, type QuotationUpdate } from '@/services/api'
import MergeDialog from '@/components/MergeDialog'
import DeleteDialog from '@/components/DeleteDialog'
import { useAuth } from '@/auth'
import { Async, DOC_TYPES, DocTypeBadge, Notice, PageHeader, StatusBadge, docTypeLabel } from '@/components/ui'
import { cn, download, fmtDate, toCsv } from '@/lib/format'

type Flag = 'missing' | 'unreadable' | 'needs_review' | 'extracted' | undefined

// form key -> key used by the AI extraction (field_meta)
const META: Record<string, string> = {
  supplierName: 'supplier_name', supplierAddress: 'supplier_address', supplierPhone: 'supplier_phone', supplierEmail: 'supplier_email', supplierGstin: 'supplier_gstin',
  quotationNo: 'quotation_number', referenceNo: 'reference_number', quotationDate: 'quotation_date', validityDate: 'validity_date',
  basicAmount: 'basic_amount', discount: 'discount', gstPercent: 'gst_percent', gstAmount: 'gst_amount', transportCharges: 'transportation_charges',
  installationCharges: 'installation_charges', otherCharges: 'other_charges', grandTotal: 'grand_total',
  paymentTerms: 'payment_terms', deliveryPeriod: 'delivery_period', warranty: 'warranty', installationDetails: 'installation_details', otherConditions: 'other_conditions',
}
const ITEM_META: Record<string, string> = {
  itemName: 'item_name', modelNumber: 'model_number', brand: 'brand', capacity: 'capacity', specifications: 'specifications', description: 'description',
  quantity: 'quantity', unit: 'unit', unitRate: 'unit_rate', amount: 'amount',
}

type Form = Record<string, string>
const TEXT = ['supplierName', 'supplierAddress', 'supplierPhone', 'supplierEmail', 'supplierGstin', 'quotationNo', 'referenceNo', 'paymentTerms', 'deliveryPeriod', 'warranty', 'installationDetails', 'otherConditions'] as const
const DATES = ['quotationDate', 'validityDate'] as const
const NUMS = ['basicAmount', 'discount', 'gstPercent', 'gstAmount', 'transportCharges', 'installationCharges', 'otherCharges', 'grandTotal'] as const
const ITEM_TEXT = ['itemName', 'modelNumber', 'brand', 'capacity', 'specifications', 'description', 'unit'] as const
const ITEM_NUM = ['quantity', 'unitRate', 'amount'] as const

const LABEL: Record<string, string> = {
  supplierName: 'Supplier name', supplierAddress: 'Address', supplierPhone: 'Phone', supplierEmail: 'Email', supplierGstin: 'GSTIN',
  quotationNo: 'Quotation no.', referenceNo: 'Reference no.', quotationDate: 'Quotation date', validityDate: 'Valid until',
  basicAmount: 'Basic amount (₹)', discount: 'Discount (₹)', gstPercent: 'GST %', gstAmount: 'GST amount (₹)', transportCharges: 'Transport (₹)',
  installationCharges: 'Installation (₹)', otherCharges: 'Other charges (₹)', grandTotal: 'Grand total (₹)',
  paymentTerms: 'Payment terms', deliveryPeriod: 'Delivery period', warranty: 'Warranty', installationDetails: 'Installation details', otherConditions: 'Other conditions',
  itemName: 'Item / machine', modelNumber: 'Model', brand: 'Brand', capacity: 'Capacity', specifications: 'Specifications', description: 'Description',
  unit: 'Unit', quantity: 'Qty', unitRate: 'Rate (₹)', amount: 'Amount (₹)',
}

const str = (v: unknown) => (v == null ? '' : String(v))
// Rupee fields are shown with Indian digit grouping (3,23,105.90). num() strips the commas again before saving.
const MONEY = new Set<string>(['basicAmount', 'discount', 'gstAmount', 'transportCharges', 'installationCharges', 'otherCharges', 'grandTotal', 'unitRate', 'amount'])
const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 6 })
const show = (k: string, v: unknown) => (typeof v === 'number' && MONEY.has(k) ? money(v) : str(v))
const toForm = (q: Quotation): Form => Object.fromEntries([...TEXT, ...DATES, ...NUMS].map(k => [k, show(k, (q as unknown as Record<string, unknown>)[k])]))
const toItemForm = (i: Item): Form => Object.fromEntries([...ITEM_TEXT, ...ITEM_NUM].map(k => [k, show(k, (i as unknown as Record<string, unknown>)[k])]))
const num = (s: string): number | null => { const t = s.replace(/,/g, '').trim(); if (!t) return null; const n = Number(t); return Number.isFinite(n) ? n : NaN }
const regroup = (s: string) => { const n = num(s); return n == null || Number.isNaN(n) ? s : money(n) }
const txt = (s: string) => (s.trim() === '' ? null : s.trim())

export default function QuotationDetail() {
  const id = Number(useParams().id)
  const nav = useNavigate()
  const { data: q, error, loading, reload } = useLoad(() => api.quotation(id), [id])
  const log = useLoad(() => api.verificationLog(id), [id, q?.version])

  const [form, setForm] = useState<Form>({})
  const [docType, setDocType] = useState<string>('QUOTATION')
  const [rows, setRows] = useState<Form[]>([])
  const [touched, setTouched] = useState<Set<string>>(new Set())
  const [structure, setStructure] = useState(false)
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null)
  const [zoom, setZoom] = useState(1)
  const [showDoc, setShowDoc] = useState(false) // phones: the original page is collapsed until asked for
  const [merging, setMerging] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const { can } = useAuth()
  const canDelete = can('ADMIN', 'MANAGER')
  const [viewPage, setViewPage] = useState<number | null>(null) // which page image is shown (merged quotations have several)

  useEffect(() => {
    if (!q) return
    setForm(toForm(q)); setDocType(q.docType ?? 'QUOTATION'); setRows(q.items.map(toItemForm)); setTouched(new Set()); setStructure(false); setChecked(false)
  }, [q?.id, q?.version]) // eslint-disable-line react-hooks/exhaustive-deps

  const meta = (q?.fieldMeta ?? {}) as Record<string, FieldMetaEntry | string[]>
  const pages = q ? [{ pageId: q.pageId, label: `${q.documentName} · page ${q.pageNumber}` },
    ...((meta['_merged_pages'] as unknown as MergedPage[] | undefined) ?? []).map(p => ({ pageId: Number(p.pageId), label: `${p.documentName} · page ${p.pageNumber}` }))]
    .filter((p, i, all) => all.findIndex(x => x.pageId === p.pageId) === i) : []
  const shown = pages.find(p => p.pageId === viewPage) ?? pages[0]
  const img = useAuthBlob(shown ? `/api/documents/pages/${shown.pageId}/image` : null)
  const issues = (meta['_issues'] as string[] | undefined) ?? []
  const flagOf = (k: string | undefined, touchKey: string): Flag => {
    if (!k || touched.has(touchKey)) return undefined
    const m = meta[k] as (FieldMetaEntry & { flag?: string }) | undefined
    return m?.flag as Flag
  }
  const evidence = (k: string) => ((meta[k] as FieldMetaEntry | undefined)?.evidence) || ''

  const invalid = useMemo(() => {
    const bad: string[] = []
    for (const k of NUMS) if (Number.isNaN(num(form[k] ?? ''))) bad.push(LABEL[k])
    rows.forEach((r, i) => { for (const k of ITEM_NUM) if (Number.isNaN(num(r[k] ?? ''))) bad.push(`Item ${i + 1} ${LABEL[k]}`) })
    return bad
  }, [form, rows])

  const set = (k: string, v: string) => { setForm(f => ({ ...f, [k]: v })); setTouched(t => new Set(t).add(k)) }
  const setRow = (i: number, k: string, v: string) => { setRows(rs => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r))); setTouched(t => new Set(t).add(`i${i}.${k}`)) }

  const payload = (): QuotationUpdate => {
    const p: Record<string, unknown> = { version: q!.version, docType }
    for (const k of TEXT) p[k] = txt(form[k] ?? '')
    for (const k of DATES) p[k] = txt(form[k] ?? '')
    for (const k of NUMS) p[k] = num(form[k] ?? '')
    p.items = rows.map((r, i) => {
      const it: Record<string, unknown> = { lineNo: i + 1 }
      for (const k of ITEM_TEXT) it[k] = txt(r[k] ?? '')
      for (const k of ITEM_NUM) it[k] = num(r[k] ?? '')
      return it
    })
    return p as unknown as QuotationUpdate
  }

  const run = async (name: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(name); setMsg(null)
    try { await fn(); setMsg({ tone: 'ok', text: ok }); reload() }
    catch (e) { setMsg({ tone: 'bad', text: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(null) }
  }

  if (!q) return <div className="mx-auto max-w-6xl"><Async loading={loading} error={error}>{null}</Async></div>

  const rejected = q.status === 'REJECTED'
  const pending = q.status !== 'VERIFIED' && !rejected
  const sourceIsPdfOnly = img.error

  const saveDraft = () => run('draft', () => api.saveQuotation(q.id, payload(), true), 'Saved as draft. Nothing is approved yet.')
  const approve = () => run('approve', async () => {
    await api.saveQuotation(q.id, payload(), false)
    await api.approve(q.id)
  }, 'Verified and saved. This quotation is now searchable.')
  const reject = () => {
    const note = prompt('Reason for rejecting (optional):')
    if (note === null) return
    void run('reject', () => api.reject(q.id, note || undefined), 'Rejected. It will not appear in search or reports.')
  }
  const openMerge = () => {
    if (touched.size > 0 && !confirm('You have unsaved edits on this screen. Merging reloads the quotation and they will be lost. Continue?')) return
    setMerging(true)
  }
  const retryAi = () => {
    if (!confirm('Run AI extraction again for this page? Unsaved edits on this screen will be lost.')) return
    void run('retry', () => api.retryPage(q.pageId), 'AI is re-analysing this page. Check the Review Queue in a moment.')
  }

  const exportCsv = () => download(`quotation-${q.id}.csv`, toCsv([
    ['Field', 'Value'], ...[...TEXT, ...DATES].map(k => [LABEL[k], form[k] ?? '']), ...NUMS.map(k => [LABEL[k], num(form[k] ?? '') ?? '']), ['Book', q.bookNumber], ['Page', q.pageNumber],
    [], ['Item', 'Model', 'Capacity', 'Qty', 'Unit', 'Rate', 'Amount'],
    ...rows.map(r => [r.itemName, r.modelNumber, r.capacity, r.quantity, r.unit, num(r.unitRate ?? '') ?? '', num(r.amount ?? '') ?? '']),
  ]), 'text/csv')

  // a bill's number and date are labelled as such
  const noun = docType === 'INVOICE' ? 'Invoice' : docType === 'PROFORMA' ? 'Proforma' : docType === 'ESTIMATE' ? 'Estimate' : 'Quotation'
  const labelOf = (k: string) => (k === 'quotationNo' ? `${noun} no.` : k === 'quotationDate' ? `${noun} date` : LABEL[k])

  const cell = (k: string, i?: number) => {
    const touchKey = i === undefined ? k : `i${i}.${k}`
    const flag = i === undefined ? flagOf(META[k], touchKey) : structure ? undefined : flagOf(`items[${i}].${ITEM_META[k]}`, touchKey)
    const value = i === undefined ? form[k] ?? '' : rows[i]?.[k] ?? ''
    const warn = flag === 'needs_review' || flag === 'unreadable'
    const ev = i === undefined ? evidence(META[k]) : structure ? '' : evidence(`items[${i}].${ITEM_META[k]}`)
    const onChange = (v: string) => (i === undefined ? set(k, v) : setRow(i, k, v))
    return (
      <div key={k}>
        <label className="label">{labelOf(k)}</label>
        {k === 'otherConditions' || k === 'installationDetails' || k === 'specifications' || k === 'description'
          ? <textarea rows={2} className={cn('input', warn && 'border-amber-400 bg-amber-400/5')} value={value} onChange={e => onChange(e.target.value)} />
          : <input className={cn('input', warn && 'border-amber-400 bg-amber-400/5')} type={k.endsWith('Date') ? 'date' : 'text'} inputMode={(NUMS as readonly string[]).includes(k) || (ITEM_NUM as readonly string[]).includes(k) ? 'decimal' : undefined}
              value={value} onChange={e => onChange(e.target.value)} onBlur={MONEY.has(k) ? () => { const g = regroup(value); if (g !== value) onChange(g) } : undefined} placeholder={flag === 'missing' || (!value && !touched.has(touchKey)) ? 'Not captured' : ''} />}
        {warn && <p className="mt-0.5 text-xs text-amber-700">{flag === 'unreadable' ? 'Unreadable in the scan: enter from the original.' : 'AI is unsure: verify against the original.'}{ev && <> Seen: “{ev}”</>}</p>}
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-[1400px]">
      <Link to={pending ? '/review' : '/search'} className="mb-3 inline-flex items-center gap-1 text-sm text-mute hover:text-brand-deep"><ArrowLeft size={14} /> Back</Link>
      <PageHeader title={rows[0]?.itemName || 'Quotation'} subtitle={`${form.supplierName || 'Unknown supplier'} · ${form.quotationNo || 'No quotation number'} · ${q.bookNumber}, page ${q.pageNumber}`}
        actions={<>
          <DocTypeBadge type={docType} />
          <StatusBadge status={q.status} />
          {rows[0]?.itemName && <Link to={`/rates?item=${encodeURIComponent(rows[0].itemName)}`} className="btn-ghost"><Scale size={16} /> Rate history</Link>}
          <button className="btn-ghost" onClick={exportCsv}><Download size={16} /> CSV</button>
        </>} />

      {msg && <div className="mb-4"><Notice tone={msg.tone === 'ok' ? 'info' : 'warn'}>{msg.text}</Notice></div>}
      {pending && (
        <div className="mb-4"><Notice>
          This record was read by AI and is <b>not verified</b>. Check every highlighted field against the original page, correct anything wrong, then approve. Unreadable values are left empty on purpose.
        </Notice></div>
      )}
      {issues.length > 0 && (
        <div className="mb-4 rounded-lg border border-amber-400/30 bg-amber-400/5 px-4 py-3 text-sm text-amber-800">
          <div className="mb-1 flex items-center gap-2 font-medium"><TriangleAlert size={15} /> Checks that failed</div>
          <ul className="list-disc pl-5">{issues.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </div>
      )}

      <button className="btn-ghost mb-4 w-full lg:hidden" onClick={() => setShowDoc(s => !s)}><FileImage size={16} /> {showDoc ? 'Hide original page' : 'View original page'}</button>
      <div className="grid gap-6 lg:grid-cols-2">
        {/* original document */}
        <section className={cn('card max-h-[75vh] flex-col self-start lg:sticky lg:top-24 lg:max-h-[80vh] lg:flex', showDoc ? 'flex' : 'hidden')}>
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <h2 className="min-w-0 truncate text-sm font-semibold text-ink">Original · {shown?.label}</h2>
            <div className="flex items-center gap-1">
              <button className="btn-ghost p-1.5" aria-label="Zoom out" onClick={() => setZoom(z => Math.max(0.5, z - 0.25))}><ZoomOut size={15} /></button>
              <span className="w-10 text-center text-xs text-mute">{Math.round(zoom * 100)}%</span>
              <button className="btn-ghost p-1.5" aria-label="Zoom in" onClick={() => setZoom(z => Math.min(3, z + 0.25))}><ZoomIn size={15} /></button>
              <button className="btn-ghost px-2 py-1 text-xs" onClick={() => void downloadFile(`/api/documents/${q.documentId}/file?download=true`, q.documentName)}>File</button>
            </div>
          </div>
          {pages.length > 1 && (
            <div className="flex gap-1 overflow-x-auto border-b border-line px-3 py-2" role="tablist" aria-label="Pages of this quotation">
              {pages.map((p, i) => (
                <button key={p.pageId} role="tab" aria-selected={p.pageId === shown?.pageId} title={p.label}
                  className={cn('whitespace-nowrap rounded-full px-3 py-1 text-xs', p.pageId === shown?.pageId ? 'bg-ink text-page' : 'text-soft hover:bg-hover')}
                  onClick={() => setViewPage(p.pageId)}>Page {i + 1}</button>
              ))}
            </div>
          )}
          <div className="min-h-[300px] flex-1 overflow-auto bg-sunken p-2">
            {img.url && <img src={img.url} alt={`Original: ${shown?.label}`} style={{ width: `${zoom * 100}%`, maxWidth: 'none' }} />}
            {!img.url && !sourceIsPdfOnly && <p className="p-8 text-center text-sm text-mute">Loading page…</p>}
            {sourceIsPdfOnly && (
              <div className="grid place-items-center p-10 text-center text-sm text-mute"><div><FileWarning className="mx-auto mb-2" size={30} />The page image is not available. Use “File” to open the original upload.</div></div>
            )}
          </div>
        </section>

        {/* editable fields */}
        <div className="space-y-4 pb-44 lg:pb-0">
          <section className="card space-y-3 p-5">
            <h2 className="font-semibold text-ink">Supplier</h2>
            <div className="grid gap-3 sm:grid-cols-2">{['supplierName', 'supplierGstin', 'supplierPhone', 'supplierEmail'].map(k => cell(k))}</div>
            {cell('supplierAddress')}
          </section>

          <section className="card space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-semibold text-ink">{docTypeLabel(docType)}</h2>
              <label className="flex items-center gap-2 text-xs text-mute">Type
                <select className="input w-auto py-1.5 text-sm" value={docType} onChange={e => { setDocType(e.target.value); setTouched(t => new Set(t).add('docType')) }}>
                  {DOC_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">{['quotationNo', 'referenceNo', 'quotationDate', 'validityDate'].map(k => cell(k))}</div>
            {q.aiSummary && <p className="rounded-lg bg-page p-3 text-xs text-soft"><b>AI summary:</b> {q.aiSummary}</p>}
          </section>

          <section className="card space-y-3 p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-ink">Items</h2>
              <button className="btn-ghost py-1 text-xs" onClick={() => { setRows(r => [...r, toItemForm({} as Item)]); setStructure(true) }}><Plus size={14} /> Add item</button>
            </div>
            {!rows.length && <p className="text-sm text-amber-700">No items were captured. Add the machine or material before approving.</p>}
            {rows.map((_, i) => (
              <div key={i} className="space-y-3 rounded-lg border border-line p-3">
                <div className="flex items-center justify-between text-xs text-mute">
                  <span>Item {i + 1}</span>
                  <button aria-label={`Remove item ${i + 1}`} className="hover:text-red-600" onClick={() => { setRows(r => r.filter((_, j) => j !== i)); setStructure(true) }}><Trash2 size={14} /></button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">{['itemName', 'modelNumber', 'brand', 'capacity'].map(k => cell(k, i))}</div>
                {cell('specifications', i)}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{['quantity', 'unit', 'unitRate', 'amount'].map(k => cell(k, i))}</div>
              </div>
            ))}
          </section>

          <section className="card space-y-3 p-5">
            <h2 className="font-semibold text-ink">Amounts</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{NUMS.map(k => cell(k))}</div>
          </section>

          <section className="card space-y-3 p-5">
            <h2 className="font-semibold text-ink">Terms</h2>
            <div className="grid gap-3 sm:grid-cols-2">{['paymentTerms', 'deliveryPeriod', 'warranty'].map(k => cell(k))}</div>
            {cell('installationDetails')}{cell('otherConditions')}
          </section>

          {!rejected && (
            <section className="card fixed inset-x-3 bottom-[4.75rem] z-20 space-y-2 bg-surface/95 p-3 shadow-xl backdrop-blur-xl lg:sticky lg:inset-x-auto lg:bottom-3 lg:space-y-3 lg:p-4">
              {invalid.length > 0 && <p className="text-sm text-red-600">Not a valid number: {invalid.join(', ')}</p>}
              {pending && (
                <label className="flex items-center gap-2 text-[13px] text-soft sm:items-start sm:text-sm">
                  <input type="checkbox" className="mt-1" checked={checked} onChange={e => setChecked(e.target.checked)} />
                  I checked these values against the original page.
                </label>
              )}
              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                <button className="btn-primary col-span-2 sm:col-span-1" disabled={!!busy || invalid.length > 0 || (pending && !checked)} onClick={approve}>
                  <CheckCircle2 size={16} /> {pending ? 'Approve & Save' : 'Save changes & re-approve'}
                </button>
                <button className="btn-ghost px-2 text-[13px] sm:px-4 sm:text-sm" disabled={!!busy || invalid.length > 0} onClick={saveDraft}><Save size={16} /> Save as Draft</button>
                <button className="btn-ghost px-2 text-[13px] sm:px-4 sm:text-sm" disabled={!!busy} onClick={retryAi}><RotateCw size={16} /> Retry AI</button>
                <button className="btn-ghost px-2 text-[13px] sm:px-4 sm:text-sm" disabled={!!busy} onClick={openMerge}><Merge size={16} /> Merge</button>
                <div className="contents sm:ml-auto sm:flex sm:gap-2">
                  <button className="btn-ghost px-2 text-[13px] text-red-600 sm:px-4 sm:text-sm" disabled={!!busy} onClick={reject}><XCircle size={16} /> Reject</button>
                  {canDelete && <button className="btn-ghost px-2 text-[13px] text-red-600 sm:px-4 sm:text-sm" disabled={!!busy} onClick={() => setDeleting(true)}><Trash2 size={16} /> Delete</button>}
                </div>
              </div>
              {!pending && <p className="hidden text-xs text-mute sm:block">Editing a verified record sends it back to “Needs review” until it is approved again.</p>}
            </section>
          )}
          {rejected && (
            <div className="space-y-2">
              <Notice>This quotation was rejected. <button className="underline" onClick={() => nav('/review')}>Back to the review queue</button></Notice>
              {canDelete && <button className="btn-ghost text-red-600" onClick={() => setDeleting(true)}><Trash2 size={16} /> Delete</button>}
            </div>
          )}

          <section className="card p-5">
            <h2 className="mb-2 font-semibold text-ink">Verification log</h2>
            {!log.data?.length ? <p className="text-sm text-mute">No actions yet.</p> : (
              <ul className="space-y-1 text-sm text-soft">
                {log.data.map((l, i) => <li key={i}><b>{str(l.action)}</b> by {str(l.performed_by)} · {fmtDate(str(l.performed_at))}{l.note ? ` · ${str(l.note)}` : ''}</li>)}
              </ul>
            )}
          </section>
        </div>
      </div>
      {deleting && <DeleteDialog q={q} onClose={() => setDeleting(false)} onDeleted={() => { if (window.history.length > 1) nav(-1); else nav('/') }} />}
      {merging && <MergeDialog target={q} onClose={() => setMerging(false)} onMerged={m => {
        setMerging(false); setViewPage(null)
        setMsg({ tone: 'ok', text: `Merged. This quotation now has ${m.items.length} items. Check it against every page, then approve.` })
        reload()
      }} />}
    </div>
  )
}
