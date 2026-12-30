import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, BookOpen, Layers, Upload, Search, TrendingUp, Scale, FileBarChart, Settings,
  Menu, X, Camera, Files, Sparkles, ClipboardCheck, LogOut, Plus, Store,
} from 'lucide-react'
import { cn } from '@/lib/format'
import { useAuth } from '@/auth'
import { ThemeToggle } from '@/theme'
import ChatAssistant from '@/components/ChatAssistant'
import { prefetchMainTabs } from '@/services/api'

const nav = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/suppliers', label: 'Suppliers & Bills', icon: Store },
  { to: '/books', label: 'Quotation Books', icon: BookOpen },
  { to: '/categories', label: 'Categories', icon: Layers },
  { to: '/upload', label: 'Upload', icon: Upload, children: [
    { to: '/upload?mode=bulk', label: 'Bulk Upload', sub: 'Old books', icon: Files },
    { to: '/upload?mode=camera', label: 'Camera Upload', sub: 'New', icon: Camera },
  ] },
  { to: '/review', label: 'Review Queue', icon: ClipboardCheck },
  { to: '/search', label: 'Search', icon: Search },
  { to: '/rates', label: 'Rate History', icon: TrendingUp },
  { to: '/compare', label: 'Comparison', icon: Scale },
  { to: '/reports', label: 'Reports', icon: FileBarChart },
  { to: '/settings', label: 'Settings', icon: Settings },
]

function Logo() {
  return (
    <div className="flex items-center gap-3 px-2">
      <img src="/icon-192.png" alt="Quotation Library" className="h-12 w-12 shrink-0 object-contain drop-shadow-[0_6px_14px_rgba(224,7,16,.35)]" />
      <div className="leading-tight">
        <div className="font-display text-[14px] font-bold uppercase leading-[1.05] tracking-[.05em] text-white" style={{ fontStretch: '100%' }}>Quotation<br />Library</div>
        <div className="mt-1 whitespace-nowrap font-display text-[9.5px] font-semibold uppercase tracking-[.16em] text-[#ff8a80]" style={{ fontStretch: '100%' }}>Junior Processing Mill</div>
      </div>
    </div>
  )
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { me, logout } = useAuth()
  return (
    <div className="flex h-full flex-col gap-6 p-4">
      <Logo />
      <nav className="flex-1 space-y-1 overflow-y-auto">
        {nav.map(n => (
          <div key={n.to}>
            <NavLink
              to={n.to} end={n.end} onClick={onNavigate}
              className={({ isActive }) => cn(
                'flex items-center gap-3 rounded-lg px-3 py-2.5 font-display text-[11.5px] font-semibold uppercase tracking-[.11em] transition-all duration-200 hover:translate-x-0.5',
                isActive && !n.children ? 'bg-gradient-to-r from-[#E00710]/25 to-white/[.02] text-white shadow-[inset_3px_0_0_#E00710]' : 'text-[#c9c5bc] hover:bg-white/5 hover:text-white')}
              style={{ fontStretch: '110%' }}
            >
              <n.icon size={17} /> {n.label}
            </NavLink>
            {n.children && (
              <div className="ml-5 mt-1 space-y-0.5 border-l border-white/10 pl-3">
                {n.children.map(c => (
                  <NavLink key={c.to} to={c.to} onClick={onNavigate}
                    className="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs text-[#b5b0a4] hover:text-brand-soft">
                    <c.icon size={14} /> {c.label} <span className="text-[#8d887c]">({c.sub})</span>
                  </NavLink>
                ))}
              </div>
            )}
          </div>
        ))}
      </nav>
      <div className="rounded-xl border border-white/10 bg-white/[.03] p-3 text-xs">
        <div className="flex items-center gap-2 text-[#d8d4c8]"><Sparkles size={14} className="text-accent-soft" /> AI extraction</div>
        <div className="mt-1 text-[#b5b0a4]">Signed in as {me?.username}</div>
        <button onClick={logout} className="mt-2 flex items-center gap-1.5 text-[#d8d4c8] hover:text-brand-soft"><LogOut size={14} /> Sign out</button>
      </div>
    </div>
  )
}

/** Phone / tablet navigation: the five things people do most, reachable with a thumb. */
function BottomNav({ onMore }: { onMore: () => void }) {
  const item = 'flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium transition-colors'
  const cls = ({ isActive }: { isActive: boolean }) => cn(item, isActive ? 'text-brand-deep' : 'text-mute')
  return (
    <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-30 border-t border-line/70 bg-surface/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden">
      <div className="mx-auto flex max-w-md items-end px-2">
        <NavLink to="/" end className={cls}><LayoutDashboard size={21} />Home</NavLink>
        <NavLink to="/review" className={cls}><ClipboardCheck size={21} />Review</NavLink>
        <NavLink to="/upload" className="flex flex-1 flex-col items-center gap-0.5 pb-2 text-[11px] font-medium text-brand-deep" aria-label="Upload">
          <span className="-mt-5 grid h-12 w-12 place-items-center rounded-full bg-brand text-white shadow-lg" ><Plus size={24} /></span>Upload
        </NavLink>
        <NavLink to="/search" className={cls}><Search size={21} />Search</NavLink>
        <button type="button" onClick={onMore} className={cn(item, 'text-mute')}><Menu size={21} />More</button>
      </div>
    </nav>
  )
}

export default function Layout(): ReactNode {
  const [open, setOpen] = useState(false)
  useEffect(() => { prefetchMainTabs() }, []) // signed in: warm up the other tabs
  const [q, setQ] = useState('')
  const navigate = useNavigate()
  const loc = useLocation()
  const { me } = useAuth()
  return (
    <div className="flex h-full">
      <aside className="sidebar hidden w-64 shrink-0 border-r border-white/5 lg:block"><Sidebar /></aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" onClick={() => setOpen(false)}>
          <div className="absolute inset-0 bg-black/40" />
          <aside className="sidebar relative h-full w-72 border-r border-white/5" onClick={e => e.stopPropagation()}>
            <button className="absolute right-3 top-3 text-[#d8d4c8]" onClick={() => setOpen(false)} aria-label="Close menu"><X size={20} /></button>
            <Sidebar onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col overflow-x-hidden">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-line/70 bg-surface/85 px-4 py-3 backdrop-blur-xl lg:px-8">
          <button className="lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={22} /></button>
          <form className="relative max-w-2xl flex-1" onSubmit={e => { e.preventDefault(); navigate(`/search?q=${encodeURIComponent(q)}`) }}>
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
            <input className="input pl-9" value={q} onChange={e => setQ(e.target.value)}
              placeholder="Search quotations…" />
          </form>
          <div className="ml-auto flex items-center gap-2">
            <ChatAssistant />
            <ThemeToggle />
            <div className="grid h-9 w-9 place-items-center rounded-full border border-line bg-sunken text-sm font-semibold text-ink-deep">{(me?.fullName || me?.username || '?').slice(0, 2).toUpperCase()}</div>
          </div>
        </header>
        <main className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-4 pb-28 sm:p-6 sm:pb-28 lg:p-8 lg:pb-10"><div key={loc.pathname} className="animate-fade"><Outlet /></div></main>
        <BottomNav onMore={() => setOpen(true)} />
      </div>
    </div>
  )
}
