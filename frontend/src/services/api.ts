/** Typed client for the Spring Boot API. The browser never talks to the AI service or Claude directly. */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

export const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? ''

// Kept in localStorage so a login survives closing the tab or the browser; it ends on Sign out or when the
// server-side token expires (JWT_TTL). A token left in sessionStorage by an older build is moved over once.
const TOKEN_KEY = 'jpm.token'
export const tokenStore = {
  get: () => {
    const old = sessionStorage.getItem(TOKEN_KEY)
    if (old) { localStorage.setItem(TOKEN_KEY, old); sessionStorage.removeItem(TOKEN_KEY) }
    return localStorage.getItem(TOKEN_KEY)
  },
  set: (t: string) => { clearReadCache(); localStorage.setItem(TOKEN_KEY, t) },
  clear: () => { clearReadCache(); localStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(TOKEN_KEY) },
}

let onUnauthorized: () => void = () => undefined
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn }

export interface DeletedQuotation {
  id: number; docType: string; status: string; supplierName: string | null; quotationNo: string | null; quotationDate: string | null
  grandTotal: number | null; bookNumber: string; pageNumber: number; deletedBy: string | null; deletedAt: string | null; reason: string | null
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public fieldErrors?: Record<string, string>) { super(message) }
}

// ---------- free-tier wake-up ----------
// The hosted backend sleeps when idle and takes a minute or two to start. While it starts, its host answers 503
// without CORS headers, so the browser sees either a 503 or a network error. Requests then wait for the server
// instead of failing, and a banner tells people what is happening.
export type ServerState = 'ok' | 'waking'
let server: { state: ServerState; since: number } = { state: 'ok', since: 0 }
const listeners = new Set<() => void>()
const setServerState = (state: ServerState) => {
  if (state === server.state) return
  server = { state, since: state === 'waking' ? Date.now() : 0 }
  listeners.forEach(l => l())
}
const subscribeServer = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
/** The current wake-up state; a change made before a component subscribed is still seen. */
export const useServerState = () => useSyncExternalStore(subscribeServer, () => server)

const WAKE_LIMIT_MS = 4 * 60_000
async function isUp(): Promise<boolean> {
  try { return (await fetch(`${API_BASE}/actuator/health`, { cache: 'no-store' })).ok } catch { return false }
}
let waking: Promise<boolean> | null = null
/** Resolves true once the backend answers its health check (false after about four minutes). */
function waitForServer(): Promise<boolean> {
  waking ??= (async () => {
    const start = Date.now()
    if (await isUp()) return true
    setServerState('waking')
    while (Date.now() - start < WAKE_LIMIT_MS) {
      await new Promise(r => setTimeout(r, 4000))
      if (await isUp()) { setServerState('ok'); return true }
    }
    setServerState('ok')
    return false
  })().finally(() => { waking = null })
  return waking
}
/** Starts waking the backend as soon as the app opens, so it is usually ready by the time someone has logged in. */
export function warmUp() { void waitForServer() }

async function raw(path: string, init: RequestInit = {}, retried = false): Promise<Response> {
  const headers = new Headers(init.headers)
  const t = tokenStore.get()
  if (t) headers.set('Authorization', `Bearer ${t}`)
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  let res: Response | null = null
  try { res = await fetch(`${API_BASE}${path}`, { ...init, headers }) } catch { /* network error, or the host's CORS-less 503 page */ }
  if (!res || res.status === 503) {
    // Retry only when the server was really down: the first request never reached it, so even an upload is safe to resend.
    const wasDown = !(await isUp())
    if (!retried && wasDown && await waitForServer()) return raw(path, init, true)
    if (!res) throw new ApiError(0, wasDown ? 'The server is taking too long to start. Try again in a minute.' : 'Cannot reach the server. Check your internet connection.')
  }
  if (res.status === 401 && !path.startsWith('/api/auth/login')) { tokenStore.clear(); onUnauthorized() }
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`, fields: Record<string, string> | undefined
    try { const b = await res.json(); msg = b.message ?? b.error ?? msg; fields = b.fieldErrors ?? b.errors } catch { /* not JSON */ }
    throw new ApiError(res.status, msg, fields)
  }
  return res
}

// ---------- read cache ----------
// The server is far from the database, so every screen costs a round trip. Answers to GET requests are kept for the
// session: a tab opened again shows what it showed last time at once, while a fresh copy is fetched in the background
// and swapped in if it changed. Any change (save, approve, delete, upload...) empties the cache, so nothing stale lingers.
const readCache = new Map<string, { data: unknown; at: number }>()
const inflight = new Map<string, Promise<unknown>>()
const cacheListeners = new Set<() => void>()
const REVALIDATE_AFTER_MS = 2000
let cacheGeneration = 0
// progress of uploads being read by the AI changes by itself: always asked fresh
const LIVE = ['/api/processing', '/api/documents']
export function clearReadCache() { readCache.clear(); inflight.clear(); cacheGeneration++ }

function fetchFresh<T>(path: string): Promise<T> {
  let p = inflight.get(path)
  if (!p) {
    const gen = cacheGeneration
    p = raw(path).then(async res => {
      const data = res.status === 204 ? undefined : await res.json()
      if (gen === cacheGeneration) readCache.set(path, { data, at: Date.now() })
      return data
    }).finally(() => { if (inflight.get(path) === p) inflight.delete(path) })
    inflight.set(path, p)
  }
  return p as Promise<T>
}

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  if ((init?.method ?? 'GET').toUpperCase() !== 'GET') {
    try {
      const res = await raw(path, init)
      return (res.status === 204 ? undefined : await res.json()) as T
    } finally {
      if (!path.startsWith('/api/chat')) clearReadCache() // asking the assistant changes nothing
    }
  }
  if (LIVE.some(prefix => path.startsWith(prefix))) {
    const res = await raw(path, init)
    return (res.status === 204 ? undefined : await res.json()) as T
  }
  const hit = readCache.get(path)
  if (!hit) return fetchFresh<T>(path)
  if (Date.now() - hit.at > REVALIDATE_AFTER_MS && !inflight.has(path)) {
    const before = JSON.stringify(hit.data)
    fetchFresh(path).then(d => { if (JSON.stringify(d) !== before) cacheListeners.forEach(l => l()) }).catch(() => undefined)
  }
  return hit.data as T
}

/** Loads the main tabs' data in the background after sign-in, so the first visit to each tab is instant too. */
export function prefetchMainTabs() {
  const run = () => {
    const calls: (() => Promise<unknown>)[] = [
      () => api.dashboard(), () => api.quotations({ status: 'NEEDS_REVIEW', page: 0, size: 20 }), () => api.categories(),
      () => api.books(), () => api.supplierSummary(), () => api.reportTypes().then(t => (t[0] ? api.report(t[0]) : null)), () => api.itemNames(undefined), () => api.allQuotations(),
    ]
    // a few at a time, so they never hold up what the person clicks next
    let i = 0
    const next = (): Promise<void> => (i < calls.length ? calls[i++]().catch(() => undefined).then(next) : Promise.resolve())
    void Promise.all([next(), next(), next()])
  }
  const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback
  if (idle) idle(run, { timeout: 1500 }); else setTimeout(run, 300)
}

const qs = (o: Record<string, string | number | boolean | null | undefined>) => {
  const p = new URLSearchParams()
  Object.entries(o).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') p.set(k, String(v)) })
  const s = p.toString()
  return s ? `?${s}` : ''
}

// ---------- types (mirror the backend DTOs) ----------
export type Status = 'DRAFT' | 'NEEDS_REVIEW' | 'VERIFIED' | 'REJECTED'
export interface Category { id: number; name: string; description?: string; status?: string; bookCount?: number; quotationCount?: number }
export interface Book { id: number; categoryId: number; categoryName: string; bookNumber: string; name: string; description?: string; totalPages?: number; status: string; remarks?: string; createdAt: string
  quotationCount: number; otherCount: number }
export interface Item { id?: number | null; lineNo?: number | null; itemName: string | null; modelNumber: string | null; brand: string | null; capacity: string | null
  specifications: string | null; description: string | null; quantity: number | null; unit: string | null; unitRate: number | null; amount: number | null }
/** A page of another upload that was merged into a quotation (values are text). */
export interface MergedPage { pageId: string; pageNumber: string; documentName: string; quotationId: string }
export interface FieldMetaEntry { confidence?: string; needsReview?: boolean; evidence?: string; value?: unknown }
export type DocType = 'QUOTATION' | 'INVOICE' | 'PROFORMA' | 'ESTIMATE' | 'OTHER'
export interface Quotation {
  id: number; status: Status; version: number; categoryId: number; categoryName: string; bookId: number; bookNumber: string; bookName: string
  documentId: number; documentName: string; pageId: number; pageNumber: number; endPageNumber: number | null; year: number | null
  supplierId: number | null; supplierName: string | null; supplierAddress: string | null; supplierPhone: string | null; supplierEmail: string | null; supplierGstin: string | null
  docType: DocType; quotationNo: string | null; quotationDate: string | null; validityDate: string | null; referenceNo: string | null; aiSummary: string | null
  basicAmount: number | null; discount: number | null; gstPercent: number | null; gstAmount: number | null; transportCharges: number | null
  installationCharges: number | null; otherCharges: number | null; grandTotal: number | null
  paymentTerms: string | null; deliveryPeriod: string | null; warranty: string | null; installationDetails: string | null; otherConditions: string | null
  fieldMeta: Record<string, FieldMetaEntry | string[]>; items: Item[]; updatedAt: string
}
export type QuotationUpdate = Partial<Omit<Quotation, 'id' | 'status' | 'fieldMeta' | 'updatedAt'>> & { version: number }
export interface Page<T> { content: T[]; totalElements: number; number: number; size: number; totalPages: number }
export interface Hit { id: number; status: Status; quotationDate: string | null; supplier: string | null; item: string | null; specs: string | null; quotationNo: string | null
  category: string; bookId: number; bookNumber: string; bookName: string; pageNumber: number; amount: number | null; score: number; matchReason: string }
export interface SearchResponse { results: Hit[]; total: number; page: number; size: number
  interpreted: { text: string; year: number | null; minPrice: number | null; maxPrice: number | null; sort: string | null; tokens: string[] } }
export interface RatePoint { quotationId: number; date: string | null; supplier: string | null; item: string; capacity: string | null; modelNumber: string | null; unit: string | null
  rate: number | null; derived: boolean; quantity: number | null; amount: number | null; gstPercent: number | null; gstAmount: number | null; total: number | null; bookNumber: string; pageNumber: number; status: Status }
export interface RateStats { lowest: number | null; highest: number | null; average: number | null; current: number | null; previous: number | null
  difference: number | null; percentChange: number | null; count: number }
export interface RateHistoryResp { item: string; points: RatePoint[]; stats: RateStats; warnings: string[] }
export interface Comparison { quotations: Quotation[]; warnings: string[]; lowestTotal: number | null }
export interface Dashboard {
  totalBooks: number; totalCategories: number; totalQuotations: number; recentUploads: number; pendingVerification: number
  ai: { documentsUploaded: number; pagesProcessed: number; pagesPending: number; successfullyExtracted: number; failedPages: number; pendingVerification: number }
  categories: { id: number; name: string; books: number; quotations: number }[]
  recentQuotations: { id: number; status: Status; supplier: string | null; quotationDate: string | null; category: string; bookName: string; amount: number | null; item: string | null }[]
}
export interface PageJob { id: number; pageNumber: number; status: string; attempts: number; error: string; hasImage: boolean }
export interface JobView { id: number; documentId: number; status: string; totalPages: number; processedPages: number; failedPages: number; attempts: number; error: string }
export interface DocView { id: number; bookId: number; filename: string; kind: string; source: string; sizeBytes: number; pageCount: number; status: string; uploadedAt: string }
/** A supplier with a count of its bills that are not rejected, and their combined grand total. */
export interface SupplierSummary { id: number; name: string; address: string | null; phone: string | null; email: string | null; gstin: string | null
  bills: number; verified: number; pending: number; total: number | null; firstDate: string | null; lastDate: string | null }
export interface Me { username: string; fullName: string; roles: string[] }
export interface ChatMessage { role: 'user' | 'assistant'; text: string }
export interface ChatSource { id: number; supplier: string | null; date: string | null; docType: DocType; status: Status; book: string; page: number }
export interface ChatReply { answer: string; sources: ChatSource[] }

// ---------- endpoints ----------
export const api = {
  login: (username: string, password: string) =>
    json<{ token: string; username: string; roles: string[] }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  me: () => json<Me>('/api/auth/me'),
  chat: (messages: ChatMessage[]) => json<ChatReply>('/api/chat', { method: 'POST', body: JSON.stringify({ messages }) }),
  changePassword: (currentPassword: string, newPassword: string) =>
    json<{ status: string }>('/api/auth/password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) }),

  categories: () => json<Category[]>('/api/categories'),
  createCategory: (b: { name: string; description?: string }) => json<Category>('/api/categories', { method: 'POST', body: JSON.stringify(b) }),
  updateCategory: (id: number, b: { name: string; description?: string }) => json<Category>(`/api/categories/${id}`, { method: 'PUT', body: JSON.stringify(b) }),
  deleteCategory: (id: number) => json<void>(`/api/categories/${id}`, { method: 'DELETE' }),
  /** The API pages books (default 20); the UI loads up to 500 at once, which is far above a notebook library. */
  books: (categoryId?: number) => json<Page<Book>>(`/api/books${qs({ categoryId, size: 500, sort: 'bookNumber' })}`).then(p => p.content),
  /** Renames a book or changes its page count; description and remarks are sent back unchanged so they are kept. */
  updateBook: (id: number, b: { categoryId: number; bookNumber: string; name: string; description?: string; totalPages?: number; remarks?: string }) =>
    json<Book>(`/api/books/${id}`, { method: 'PUT', body: JSON.stringify(b) }),
  createBook: (b: { categoryId: number; bookNumber: string; name: string; description?: string; totalPages?: number; remarks?: string }) =>
    json<Book>('/api/books', { method: 'POST', body: JSON.stringify(b) }),
  deleteBook: (id: number) => json<void>(`/api/books/${id}`, { method: 'DELETE' }),

  dashboard: () => json<Dashboard>('/api/dashboard'),
  quotations: (p: { status?: string; bookId?: number; categoryId?: number; page?: number; size?: number }) =>
    json<Page<Quotation>>(`/api/quotations${qs({ ...p, sort: 'id,desc' })}`),
  quotation: (id: number) => json<Quotation>(`/api/quotations/${id}`),
  saveQuotation: (id: number, b: QuotationUpdate, draft: boolean) =>
    json<Quotation>(`/api/quotations/${id}${qs({ draft })}`, { method: 'PUT', body: JSON.stringify(b) }),
  approve: (id: number, note?: string) => json<Quotation>(`/api/quotations/${id}/approve`, { method: 'POST', body: JSON.stringify({ note }) }),
  reject: (id: number, note?: string) => json<Quotation>(`/api/quotations/${id}/reject`, { method: 'POST', body: JSON.stringify({ note }) }),
  deleteQuotation: (id: number, note?: string) => json<void>(`/api/quotations/${id}`, { method: 'DELETE', body: JSON.stringify({ note }) }),
  deletedQuotations: () => json<DeletedQuotation[]>('/api/quotations/deleted'),
  restoreQuotation: (id: number) => json<Quotation>(`/api/quotations/${id}/restore`, { method: 'POST' }),
  /** Appends quotation `sourceId` (e.g. another page of the same quotation) to `id`; the source is kept as rejected. */
  merge: (id: number, sourceId: number, version: number) =>
    json<Quotation>(`/api/quotations/${id}/merge`, { method: 'POST', body: JSON.stringify({ sourceId, version }) }),
  history: (id: number) => json<Record<string, unknown>[]>(`/api/quotations/${id}/history`),
  verificationLog: (id: number) => json<Record<string, unknown>[]>(`/api/quotations/${id}/verification-log`),

  search: (p: Record<string, string | number | boolean | undefined>) => json<SearchResponse>(`/api/search${qs(p)}`),
  supplierSummary: () => json<SupplierSummary[]>('/api/suppliers/summary'),
  /** Every quotation (all statuses) for the bills register; the API caps one page at 2000, far above this library's size. */
  allQuotations: () => json<Page<Quotation>>(`/api/quotations${qs({ size: 2000, sort: 'id,desc' })}`).then(p => p.content),
  suppliers: (q?: string) => json<{ id: number; name: string }[]>(`/api/suppliers${qs({ q })}`),
  itemNames: (q?: string) => json<string[]>(`/api/items${qs({ q })}`),
  rateHistory: (item: string, supplierId?: number, includeUnverified = false) =>
    json<RateHistoryResp>(`/api/rate-history${qs({ item, supplierId, includeUnverified })}`),
  compare: (ids: number[]) => json<Comparison>(`/api/comparison?ids=${ids.join(',')}`),

  reportTypes: () => json<string[]>('/api/reports'),
  report: (type: string) => json<Record<string, unknown>[]>(`/api/reports/${type}`),

  upload: (bookId: number, file: File, source: 'BULK' | 'CAMERA') => {
    const f = new FormData(); f.append('file', file)
    return json<{ documentId: number; jobId: number; status: string }>(`/api/uploads${qs({ bookId, source })}`, { method: 'POST', body: f })
  },
  /** Photos that are the pages of ONE quotation, in page order; after reading they are joined into one quotation. */
  uploadGroup: (bookId: number, files: File[], source: 'BULK' | 'CAMERA') => {
    const f = new FormData(); files.forEach(x => f.append('files', x))
    return json<{ documentId: number; jobId: number; status: string }[]>(`/api/uploads/group${qs({ bookId, source })}`, { method: 'POST', body: f })
  },
  documentProcessing: (docId: number) => json<{ job: JobView; pages: PageJob[] }>(`/api/processing/documents/${docId}`),
  retryJob: (id: number) => json<unknown>(`/api/processing/jobs/${id}/retry`, { method: 'POST' }),
  retryPage: (id: number) => json<unknown>(`/api/processing/pages/${id}/retry`, { method: 'POST' }),
  documents: (bookId: number) => json<DocView[]>(`/api/documents${qs({ bookId })}`),
}

/** Authenticated file download (CSV exports etc.). */
export async function downloadFile(path: string, filename: string) {
  const res = await raw(path)
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Images/PDFs sit behind the JWT, so <img src> can't load them directly; fetch as a blob instead. */
export function useAuthBlob(path: string | null): { url: string | null; error: boolean; type: string } {
  const [state, setState] = useState<{ url: string | null; error: boolean; type: string }>({ url: null, error: false, type: '' })
  useEffect(() => {
    if (!path) { setState({ url: null, error: false, type: '' }); return }
    let revoked: string | null = null, cancelled = false
    setState({ url: null, error: false, type: '' })
    raw(path).then(async r => {
      const b = await r.blob()
      if (cancelled) return
      revoked = URL.createObjectURL(b)
      setState({ url: revoked, error: false, type: b.type })
    }).catch(() => { if (!cancelled) setState({ url: null, error: true, type: '' }) })
    return () => { cancelled = true; if (revoked) URL.revokeObjectURL(revoked) }
  }, [path])
  return state
}

/** Small data-loading hook with reload. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]): { data: T | null; error: string | null; loading: boolean; reload: () => void } {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)
  const lastKey = useRef<string | null>(null)
  // a newer copy arrived in the read cache: read it again (from the cache, so no extra request)
  useEffect(() => { const l = () => setTick(t => t + 1); cacheListeners.add(l); return () => { cacheListeners.delete(l) } }, [])
  useEffect(() => {
    let cancelled = false
    const key = JSON.stringify(deps)
    // the skeleton only shows for a different question; a refresh keeps what is on screen until the new copy is in
    if (key !== lastKey.current) { setLoading(true); lastKey.current = key }
    fn().then(d => { if (!cancelled) { setData(d); setError(null) } })
      .catch(e => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick])
  return { data, error, loading, reload: () => setTick(t => t + 1) }
}
