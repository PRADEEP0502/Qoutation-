import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, setUnauthorizedHandler, tokenStore, type Me } from '@/services/api'

interface Auth {
  me: Me | null
  ready: boolean
  login(username: string, password: string): Promise<void>
  logout(): void
  can(...roles: string[]): boolean
}

const Ctx = createContext<Auth | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null)
  const [ready, setReady] = useState(false)

  const logout = useCallback(() => { tokenStore.clear(); setMe(null) }, [])

  useEffect(() => {
    setUnauthorizedHandler(logout)
    if (!tokenStore.get()) { setReady(true); return }
    api.me().then(setMe).catch(() => tokenStore.clear()).finally(() => setReady(true))
  }, [logout])

  const login = useCallback(async (username: string, password: string) => {
    const r = await api.login(username, password)
    tokenStore.set(r.token)
    setMe(await api.me())
  }, [])

  const value = useMemo<Auth>(() => ({
    me, ready, login, logout,
    can: (...roles) => !!me && roles.some(r => me.roles.includes(r)),
  }), [me, ready, login, logout])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth() {
  const a = useContext(Ctx)
  if (!a) throw new Error('AuthProvider missing')
  return a
}
