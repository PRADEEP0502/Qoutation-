import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { Loader2, RotateCcw, Send, Sparkles, X } from 'lucide-react'
import { api, ApiError, type ChatMessage, type ChatSource } from '@/services/api'
import { cn, fmtDate } from '@/lib/format'

type Turn = ChatMessage & { sources?: ChatSource[]; error?: boolean }

const KEY = 'jpm.chat'
const EXAMPLES = [
  'Which supplier has the lowest rate for CPVC pipe?',
  'Velusri last quotation eppo?',
  'How many bills were uploaded this month?',
  'How do I compare two quotations?',
]

/** Header button that opens the assistant in a side panel. */
export default function ChatAssistant() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])
  return (
    <>
      <button className="flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-sm font-semibold text-ink transition hover:border-brand/40 hover:text-brand-deep"
        onClick={() => setOpen(true)} aria-label="Ask the assistant">
        <Sparkles size={16} className="text-brand" /><span className="hidden sm:inline">Ask AI</span>
      </button>
      {open && createPortal(<Panel onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}

function Panel({ onClose }: { onClose: () => void }) {
  const [turns, setTurns] = useState<Turn[]>(() => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? '[]') } catch { return [] } })
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { sessionStorage.setItem(KEY, JSON.stringify(turns.slice(-30))) }, [turns])
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [turns, busy])
  useEffect(() => { input.current?.focus() }, [])

  const ask = async (q: string, base: Turn[] = turns) => {
    const question = q.trim()
    if (!question || busy) return
    const next: Turn[] = [...base.filter(t => !t.error), { role: 'user', text: question }]
    setTurns(next); setText(''); setBusy(true)
    try {
      const r = await api.chat(next.map(({ role, text }) => ({ role, text })))
      setTurns([...next, { role: 'assistant', text: r.answer, sources: r.sources }])
    } catch (e) {
      setTurns([...next, { role: 'assistant', text: e instanceof ApiError ? e.message : 'Something went wrong. Try again.', error: true }])
    } finally { setBusy(false) }
  }
  const lastQuestion = [...turns].reverse().find(t => t.role === 'user')?.text

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Assistant">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[2px]" onClick={onClose} />
      <section className="animate-fade relative flex h-full w-full flex-col border-l border-line bg-page shadow-2xl sm:max-w-[440px]">
        <header className="flex items-center gap-3 border-b border-line bg-surface px-4 py-3">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand text-white"><Sparkles size={18} /></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] leading-tight text-ink">Ask AI</h2>
            <p className="text-xs text-mute">Answers from your quotations and bills only</p>
          </div>
          {turns.length > 0 && <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => setTurns([])} disabled={busy} title="Start a new chat"><RotateCcw size={14} /> New</button>}
          <button className="rounded-lg p-1.5 text-mute hover:bg-hover hover:text-ink" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {!turns.length && (
            <div className="space-y-4 pt-6 text-center">
              <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand/10 text-brand"><Sparkles size={26} /></span>
              <div>
                <p className="font-semibold text-ink">Ask about rates, suppliers or bills</p>
                <p className="mt-1 text-sm text-soft">English, Tanglish or Tamil. Every figure links to the quotation it came from.</p>
              </div>
              <div className="flex flex-col gap-2 text-left">
                {EXAMPLES.map(e => (
                  <button key={e} className="rounded-xl border border-line bg-surface px-3.5 py-2.5 text-left text-sm text-ink transition hover:border-brand/40 hover:bg-hover" onClick={() => ask(e)}>{e}</button>
                ))}
              </div>
            </div>
          )}
          {turns.map((t, i) => t.role === 'user'
            ? <div key={i} className="flex justify-end"><div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-brand px-3.5 py-2 text-sm text-white">{t.text}</div></div>
            : (
              <div key={i} className="max-w-[92%] space-y-2">
                <div className={cn('rounded-2xl rounded-bl-md border px-3.5 py-2.5 text-sm', t.error ? 'border-amber-500/40 bg-amber-500/10 text-amber-800' : 'border-line bg-surface text-ink')}>
                  {t.error ? t.text : <Answer text={t.text} sources={t.sources ?? []} onOpen={onClose} />}
                  {t.error && i === turns.length - 1 && lastQuestion && (
                    <button className="mt-2 flex items-center gap-1 text-xs font-semibold text-brand-deep hover:underline" onClick={() => ask(lastQuestion, turns.slice(0, -2))}><RotateCcw size={12} /> Try again</button>
                  )}
                </div>
                {!!t.sources?.length && (
                  <div className="flex flex-wrap gap-1.5">
                    {t.sources.map(s => (
                      <Link key={s.id} to={`/quotations/${s.id}`} onClick={onClose}
                        className="rounded-lg border border-line bg-surface px-2 py-1 text-[11px] text-soft transition hover:border-brand/40 hover:text-brand-deep">
                        <b className="text-ink">#{s.id}</b> · {s.supplier ?? 'Unknown'}{s.date ? ` · ${fmtDate(s.date)}` : ''} · {s.book} p.{s.page}
                        {s.status !== 'VERIFIED' && <span className="ml-1 text-amber-700">(not verified)</span>}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            ))}
          {busy && <div className="flex items-center gap-2 text-sm text-mute"><Loader2 size={16} className="animate-spin" /> Looking it up…</div>}
          <div ref={end} />
        </div>

        <form className="border-t border-line bg-surface p-3 pb-[max(.75rem,env(safe-area-inset-bottom))]" onSubmit={e => { e.preventDefault(); void ask(text) }}>
          <div className="flex items-end gap-2">
            <textarea ref={input} rows={1} className="input max-h-32 min-h-[42px] flex-1 resize-none py-2.5" placeholder="Ask a question…" value={text} maxLength={1000}
              onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(text) } }} />
            <button className="btn-primary h-[42px] px-3.5" disabled={busy || !text.trim()} aria-label="Send"><Send size={16} /></button>
          </div>
          <p className="mt-1.5 text-[11px] text-mute">AI can misread a page. Open the linked quotation before you rely on a figure.</p>
        </form>
      </section>
    </div>
  )
}

/** Renders **bold**, "- " bullets and [#id] references as links. */
function Answer({ text, sources, onOpen }: { text: string; sources: ChatSource[]; onOpen: () => void }) {
  const known = new Set(sources.map(s => s.id))
  const inline = (line: string, k: number) => line.split(/(\*\*[^*]+\*\*|\[#\d+\])/g).map((part, j) => {
    const ref = part.match(/^\[#(\d+)\]$/)
    if (ref) return known.has(Number(ref[1]))
      ? <Link key={`${k}-${j}`} to={`/quotations/${ref[1]}`} onClick={onOpen} className="mx-0.5 rounded bg-brand/10 px-1 text-[11px] font-semibold text-brand-deep hover:underline">#{ref[1]}</Link>
      : null
    if (part.startsWith('**') && part.endsWith('**')) return <b key={`${k}-${j}`} className="font-semibold">{part.slice(2, -2)}</b>
    return part
  })
  const lines = text.split('\n')
  const out: React.ReactNode[] = []
  let list: React.ReactNode[] = []
  const flush = () => { if (list.length) { out.push(<ul key={`l${out.length}`} className="my-1 list-disc space-y-0.5 pl-5">{list}</ul>); list = [] } }
  lines.forEach((l, i) => {
    const b = l.match(/^\s*[-*•]\s+(.*)$/)
    if (b) { list.push(<li key={i}>{inline(b[1], i)}</li>); return }
    flush()
    if (l.trim()) out.push(<p key={i} className="my-1 first:mt-0 last:mb-0">{inline(l, i)}</p>)
  })
  flush()
  return <div className="break-words leading-relaxed">{out}</div>
}
