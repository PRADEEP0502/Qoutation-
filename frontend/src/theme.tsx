import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'

const KEY = 'jpm.theme'
type Theme = 'light' | 'dark'

const current = (): Theme => (document.documentElement.classList.contains('dark') ? 'dark' : 'light')

function apply(t: Theme) {
  document.documentElement.classList.toggle('dark', t === 'dark')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#0B0B0C' : '#121314')
}

export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(current)
  // follow the OS setting until the user picks one explicitly
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const on = () => { if (!localStorage.getItem(KEY)) { const t: Theme = mq.matches ? 'dark' : 'light'; apply(t); setTheme(t) } }
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  const toggle = () => {
    const t: Theme = current() === 'dark' ? 'light' : 'dark'
    localStorage.setItem(KEY, t)
    apply(t); setTheme(t)
  }
  return [theme, toggle]
}

export function ThemeToggle({ className = '' }: { className?: string }) {
  const [theme, toggle] = useTheme()
  const dark = theme === 'dark'
  return (
    <button type="button" onClick={toggle} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title={dark ? 'Light mode' : 'Dark mode'}
      className={`grid h-9 w-9 place-items-center rounded-full border border-line bg-surface text-soft transition hover:border-brand hover:text-brand-deep ${className}`}>
      <span key={theme} className="animate-pop grid place-items-center">{dark ? <Sun size={16} /> : <Moon size={16} />}</span>
    </button>
  )
}
