import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { api, useLoad, type Category } from '@/services/api'
import { useAuth } from '@/auth'
import { Async, Empty, Field, Modal, PageHeader } from '@/components/ui'

export default function Categories() {
  const { can } = useAuth()
  const cats = useLoad(() => api.categories(), [])
  const books = useLoad(() => api.books(), [])
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Category | null>(null) // null: creating a new category
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const openNew = () => { setEditing(null); setName(''); setDesc(''); setErr(null); setOpen(true) }
  const openEdit = (c: Category) => { setEditing(c); setName(c.name); setDesc(c.description ?? ''); setErr(null); setOpen(true) }
  const submit = async () => {
    setBusy(true); setErr(null)
    try {
      const body = { name: name.trim(), description: desc.trim() || undefined }
      if (editing) await api.updateCategory(editing.id, body)
      else await api.createCategory(body)
      setOpen(false); setName(''); setDesc(''); cats.reload(); books.reload()
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(false) }
  }
  const remove = async (id: number, n: string) => {
    if (!confirm(`Delete category "${n}"? This only works if it has no books.`)) return
    try { await api.deleteCategory(id); cats.reload() } catch (e) { alert(e instanceof Error ? e.message : String(e)) }
  }

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Categories" subtitle="Each category holds multiple quotation books."
        actions={can('ADMIN', 'MANAGER') && <button className="btn-primary" onClick={openNew}><Plus size={16} /> New Category</button>} />
      <Async loading={cats.loading} error={cats.error}>
        {!cats.data?.length ? <Empty>No categories yet. Create one, for example Machines, Materials or Services.</Empty> : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {cats.data.map(c => {
              const cb = (books.data ?? []).filter(b => b.categoryId === c.id)
              return (
                <div key={c.id} className="card p-5">
                  <div className="flex items-start justify-between">
                    <h3 className="text-lg font-semibold text-ink">{c.name}</h3>
                    <span className="rounded-full bg-brand/10 px-2 py-0.5 text-xs text-brand-deep">{c.quotationCount ?? 0} quotes</span>
                  </div>
                  <p className="mt-1 min-h-[2.5rem] text-sm text-mute">{c.description || 'No description'}</p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {cb.map(b => <span key={b.id} className="rounded border border-line px-1.5 py-0.5 font-mono text-xs text-soft">{b.bookNumber}</span>)}
                    {!cb.length && <span className="text-xs text-mute">No books yet</span>}
                  </div>
                  <div className="mt-4 flex gap-2 text-sm">
                    <Link to={`/books?cat=${c.id}`} className="btn-ghost flex-1 py-1.5">Books ({cb.length})</Link>
                    <Link to={`/search?cat=${c.id}`} className="btn-ghost flex-1 py-1.5">Browse</Link>
                    {can('ADMIN', 'MANAGER') && <button className="btn-ghost px-2.5" aria-label={`Rename category ${c.name}`} title="Rename" onClick={() => openEdit(c)}><Pencil size={15} /></button>}
                    {can('ADMIN') && <button className="btn-ghost px-2.5" aria-label="Delete category" onClick={() => remove(c.id, c.name)}><Trash2 size={15} /></button>}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Async>

      <Modal open={open} onClose={() => setOpen(false)} title={editing ? `Rename “${editing.name}”` : 'New Category'}>
        <div className="space-y-3">
          <Field label="Name"><input className="input" value={name} onChange={e => setName(e.target.value)} autoFocus /></Field>
          <Field label="Description (optional)"><input className="input" value={desc} onChange={e => setDesc(e.target.value)} /></Field>
          {editing && <p className="text-xs text-mute">Its books and quotations stay as they are; search finds them by the new name.</p>}
          {err && <p className="text-sm text-red-600">{err}</p>}
          <button className="btn-primary w-full" disabled={busy || !name.trim() || (!!editing && name.trim() === editing.name && desc.trim() === (editing.description ?? ''))} onClick={submit}>
            {editing ? 'Save' : 'Create Category'}
          </button>
        </div>
      </Modal>
    </div>
  )
}
