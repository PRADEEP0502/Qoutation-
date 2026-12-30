import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { api, useLoad, type Book } from '@/services/api'
import { useAuth } from '@/auth'
import { Async, Empty, Field, Modal, PageHeader } from '@/components/ui'
import { cn, fmtDate } from '@/lib/format'

/** How many quotations (and bills or other documents) are in a book; deleted and rejected ones are not counted. */
function Count({ b, className }: { b: Book; className?: string }) {
  return (
    <Link to={`/search?book=${b.id}`} className={cn('flex flex-wrap items-baseline gap-x-2 hover:underline', className)} title="Open this book's quotations">
      <span className="text-base font-semibold tabular-nums text-ink">{b.quotationCount.toLocaleString('en-IN')}</span>
      <span className="text-xs text-mute">{b.quotationCount === 1 ? 'quotation' : 'quotations'}</span>
      {b.otherCount > 0 && <span className="text-xs text-mute">+ {b.otherCount.toLocaleString('en-IN')} {b.otherCount === 1 ? 'bill / other' : 'bills / others'}</span>}
    </Link>
  )
}

export default function Books() {
  const { can } = useAuth()
  const [params, setParams] = useSearchParams()
  const cat = params.get('cat') ?? ''
  const cats = useLoad(() => api.categories(), [])
  const books = useLoad(() => api.books(cat ? Number(cat) : undefined), [cat])
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Book | null>(null) // null: creating a new book
  const [form, setForm] = useState({ categoryId: '', number: '', name: '', pages: '' })
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const openNew = () => { setEditing(null); setForm(f => ({ ...f, number: '', name: '', pages: '' })); setErr(null); setOpen(true) }
  const openEdit = (b: Book) => {
    setEditing(b); setForm({ categoryId: String(b.categoryId), number: b.bookNumber, name: b.name, pages: b.totalPages ? String(b.totalPages) : '' })
    setErr(null); setOpen(true)
  }
  const unchanged = !!editing && form.number.trim() === editing.bookNumber && form.name.trim() === editing.name && form.pages === (editing.totalPages ? String(editing.totalPages) : '')
  const submit = async () => {
    setBusy(true); setErr(null)
    try {
      const totalPages = form.pages ? Number(form.pages) : undefined
      if (editing) await api.updateBook(editing.id, {
        categoryId: editing.categoryId, bookNumber: form.number.trim(), name: form.name.trim(), totalPages,
        description: editing.description, remarks: editing.remarks,
      })
      else await api.createBook({ categoryId: Number(form.categoryId || cats.data?.[0]?.id), bookNumber: form.number.trim(), name: form.name.trim(), totalPages })
      setOpen(false); setForm({ ...form, number: '', name: '', pages: '' }); books.reload()
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(false) }
  }
  const remove = async (id: number, n: string) => {
    if (!confirm(`Delete book "${n}"?`)) return
    try { await api.deleteBook(id); books.reload() } catch (e) { alert(e instanceof Error ? e.message : String(e)) }
  }

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Quotation Books" subtitle="Every book has a unique number and name."
        actions={can('ADMIN', 'MANAGER') && <button className="btn-primary" disabled={!cats.data?.length} onClick={openNew}><Plus size={16} /> New Book</button>} />
      <div className="mb-4 max-w-xs">
        <select className="input" value={cat} onChange={e => setParams(e.target.value ? { cat: e.target.value } : {})}>
          <option value="">All categories</option>
          {(cats.data ?? []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>

      <Async loading={books.loading} error={books.error}>
        {!books.data?.length ? <Empty>No books yet.{!cats.data?.length && ' Create a category first.'}</Empty> : (
          <>
          <ul className="space-y-3 md:hidden">
            {books.data.map(b => (
              <li key={b.id} className="card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-semibold text-brand-deep">{b.bookNumber}</div>
                    <div className="mt-0.5 font-medium text-ink">{b.name}</div>
                    <div className="mt-1 text-xs text-mute">{b.categoryName} · {b.totalPages ?? '—'} pages · {fmtDate(b.createdAt)}</div>
                    <Count b={b} className="mt-2" />
                  </div>
                  {can('ADMIN', 'MANAGER') && (
                    <div className="flex shrink-0 gap-1">
                      <button aria-label={`Rename book ${b.bookNumber}`} title="Rename" className="p-1 text-mute hover:text-ink" onClick={() => openEdit(b)}><Pencil size={16} /></button>
                      <button aria-label="Delete book" className="p-1 text-mute hover:text-red-600" onClick={() => remove(b.id, b.bookNumber)}><Trash2 size={16} /></button>
                    </div>
                  )}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Link to={`/search?book=${b.id}`} className="btn-ghost">Open</Link>
                  <Link to={`/upload?book=${b.id}`} className="btn-primary">Upload</Link>
                </div>
              </li>
            ))}
          </ul>
          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full min-w-[640px]">
              <thead className="border-b border-line"><tr>
                <th className="th">Number</th><th className="th">Book name</th><th className="th">Category</th>
                <th className="th text-right">Quotations</th><th className="th">Pages</th><th className="th">Created</th><th className="th" />
              </tr></thead>
              <tbody className="divide-y divide-line">
                {books.data.map(b => (
                  <tr key={b.id} className="hover:bg-hover">
                    <td className="td font-mono text-brand-deep">{b.bookNumber}</td>
                    <td className="td text-ink">{b.name}</td>
                    <td className="td text-soft">{b.categoryName}</td>
                    <td className="td text-right"><Count b={b} className="justify-end" /></td>
                    <td className="td">{b.totalPages ?? '—'}</td>
                    <td className="td text-mute">{fmtDate(b.createdAt)}</td>
                    <td className="td whitespace-nowrap text-right">
                      <Link to={`/search?book=${b.id}`} className="text-brand-deep hover:underline">Open</Link>
                      <Link to={`/upload?book=${b.id}`} className="ml-3 text-brand-deep hover:underline">Upload</Link>
                      {can('ADMIN', 'MANAGER') && <>
                        <button aria-label={`Rename book ${b.bookNumber}`} title="Rename" className="ml-3 text-mute hover:text-ink" onClick={() => openEdit(b)}><Pencil size={14} className="inline" /></button>
                        <button aria-label="Delete book" className="ml-3 text-mute hover:text-red-600" onClick={() => remove(b.id, b.bookNumber)}><Trash2 size={14} className="inline" /></button>
                      </>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Async>

      <Modal open={open} onClose={() => setOpen(false)} title={editing ? `Rename “${editing.name}”` : 'New Quotation Book'}>
        <div className="space-y-3">
          <Field label="Category">
            <select className="input" disabled={!!editing} value={form.categoryId || cats.data?.[0]?.id} onChange={e => setForm({ ...form, categoryId: e.target.value })}>
              {(cats.data ?? []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Book number (unique)"><input className="input font-mono" placeholder="MCH-07" value={form.number} onChange={e => setForm({ ...form, number: e.target.value })} /></Field>
          <Field label="Book name (unique)"><input className="input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Total pages (optional)"><input type="number" min={1} className="input" value={form.pages} onChange={e => setForm({ ...form, pages: e.target.value })} /></Field>
          {editing && <p className="text-xs text-mute">Uploads and quotations stay in this book; search finds them by the new name and number.</p>}
          {err && <p className="text-sm text-red-600">{err}</p>}
          <button className="btn-primary w-full" disabled={busy || !form.number.trim() || !form.name.trim() || unchanged} onClick={submit}>{editing ? 'Save' : 'Create Book'}</button>
        </div>
      </Modal>
    </div>
  )
}
