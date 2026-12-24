import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { ArrowUp, FileText, Plus, RotateCcw, Sparkles, X } from 'lucide-react'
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
  const [slow, setSlow] = useState(false)
  useEffect(() => { setSlow(false); if (!busy) return; const t = setTimeout(() => setSlow(true), 8000); return () => clearTimeout(t) }, [busy])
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

  const grow = (el: HTMLTextAreaElement) => { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 200)}px` }
  useEffect(() => { if (!text && input.current) input.current.style.height = '' }, [text])

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Assistant">
      <div className="absolute inset-0 bg-black/25 backdrop-blur-[2px]" onClick={onClose} />
      <section className="animate-fade relative flex h-full w-full flex-col bg-page shadow-2xl sm:max-w-[540px] sm:border-l sm:border-line">
        <header className="flex items-center gap-2.5 px-5 py-3.5">
          <Sparkles size={18} className="text-brand" />
          <h2 className="flex-1 text-[15px] font-semibold normal-case tracking-normal text-ink">Ask AI</h2>
          {turns.length > 0 && <button className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-soft transition hover:bg-hover hover:text-ink disabled:opacity-50" onClick={() => setTurns([])} disabled={busy} title="Start a new chat"><Plus size={14} /> New chat</button>}
          <button className="rounded-lg p-1.5 text-mute transition hover:bg-hover hover:text-ink" onClick={onClose} aria-label="Close"><X size={19} /></button>
        </header>

        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[460px] space-y-6 px-5 pb-6 pt-2">
            {!turns.length && (
              <div className="pt-[12vh]">
                <Sparkles size={30} className="text-brand" />
                <p className="mt-4 text-2xl font-semibold leading-snug text-ink" style={{ fontFamily: 'Georgia, \'Times New Roman\', serif' }}>How can I help with your quotations today?</p>
                <p className="mt-2 text-sm text-soft">Ask in English, Tanglish or Tamil. Every figure links to the quotation it came from.</p>
                <div className="mt-6 grid gap-2 sm:grid-cols-2">
                  {EXAMPLES.map(e => (
                    <button key={e} className="rounded-xl border border-line bg-surface px-3.5 py-3 text-left text-[13px] leading-snug text-soft transition hover:border-brand/30 hover:text-ink hover:shadow-sm" onClick={() => ask(e)}>{e}</button>
                  ))}
                </div>
              </div>
            )}
            {turns.map((t, i) => t.role === 'user'
              ? <div key={i} className="flex justify-end"><div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl bg-sunken px-4 py-2.5 text-[14.5px] leading-relaxed text-ink">{t.text}</div></div>
              : (
                <div key={i} className="flex gap-3">
                  <span className={cn('mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full', t.error ? 'bg-amber-500/15 text-amber-700' : 'bg-brand/10 text-brand')}><Sparkles size={14} /></span>
                  <div className="min-w-0 flex-1 space-y-3">
                    {t.error
                      ? <div className="text-[14.5px] leading-relaxed text-amber-800">{t.text}
                          {i === turns.length - 1 && lastQuestion && (
                            <button className="mt-2 flex items-center gap-1 text-xs font-semibold text-brand-deep hover:underline" onClick={() => ask(lastQuestion, turns.slice(0, -2))}><RotateCcw size={12} /> Try again</button>
                          )}
                        </div>
                      : <div className="text-[14.5px] text-ink"><Answer text={t.text} sources={t.sources ?? []} onOpen={onClose} /></div>}
                    {!!t.sources?.length && (
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-mute">Sources</p>
                        <div className="flex flex-wrap gap-1.5">
                          {t.sources.map(s => (
                            <Link key={s.id} to={`/quotations/${s.id}`} onClick={onClose}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11.5px] text-soft transition hover:border-brand/40 hover:text-ink">
                              <FileText size={12} className="text-mute" />
                              <b className="font-semibold text-ink">#{s.id}</b> {s.supplier ?? 'Unknown'}{s.date ? ` · ${fmtDate(s.date)}` : ''}
                              {s.status !== 'VERIFIED' && <span className="text-amber-700">· not verified</span>}
                            </Link>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            {busy && (
              <div className="flex items-center gap-3" aria-label="Thinking">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-brand/10 text-brand"><Sparkles size={14} className="animate-pulse" /></span>
                <span className="flex gap-1">{[0, 1, 2].map(d => <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-mute" style={{ animationDelay: `${d * 150}ms` }} />)}</span>
                {slow && <span className="text-xs text-mute">The AI service is busy right now, still trying…</span>}
              </div>
            )}
            <div ref={end} />
          </div>
        </div>

        <form className="px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-1" onSubmit={e => { e.preventDefault(); void ask(text) }}>
          <div className="mx-auto max-w-[480px] rounded-2xl border border-line bg-surface shadow-[0_2px_12px_rgba(0,0,0,.06)] transition focus-within:border-brand/40 focus-within:shadow-[0_2px_16px_rgba(0,0,0,.09)]">
            <textarea ref={input} rows={1} className="block max-h-[200px] w-full resize-none bg-transparent px-4 pb-1 pt-3.5 text-[14.5px] text-ink outline-none placeholder:text-mute"
              placeholder={turns.length ? 'Reply…' : 'Ask about rates, suppliers or bills…'} value={text} maxLength={1000}
              onChange={e => { setText(e.target.value); grow(e.target) }} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(text) } }} />
            <div className="flex items-center justify-between px-3 pb-2.5">
              <span className="pl-1 text-[11px] text-mute">Enter to send · Shift+Enter for a new line</span>
              <button className="grid h-8 w-8 place-items-center rounded-lg bg-brand text-white transition hover:bg-brand-deep disabled:bg-line disabled:text-mute" disabled={busy || !text.trim()} aria-label="Send"><ArrowUp size={17} strokeWidth={2.4} /></button>
            </div>
          </div>
          <p className="mx-auto mt-2 max-w-[480px] text-center text-[11px] text-mute">AI can misread a page. Open the linked quotation before you rely on a figure.</p>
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
  const flush = () => { if (list.length) { out.push(<ul key={`l${out.length}`} className="my-2 list-disc space-y-1 pl-5 marker:text-mute">{list}</ul>); list = [] } }
  lines.forEach((l, i) => {
    const b = l.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/)
    if (b) { list.push(<li key={i}>{inline(b[1], i)}</li>); return }
    flush()
    if (l.trim()) out.push(<p key={i} className="my-2 first:mt-0 last:mb-0">{inline(l, i)}</p>)
  })
  flush()
  return <div className="break-words leading-[1.7]">{out}</div>
}
