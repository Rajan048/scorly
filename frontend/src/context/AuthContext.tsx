import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api } from '../services/api'
import { getApiData } from '../services/api'
import type { User } from '../lib/types'

interface AuthContextType {
  user: User | null
  token: string | null
  loading: boolean
  login: (email: string, password: string) => Promise<User>
  logout: () => Promise<void>
  clearSession: () => void
  refreshUser: () => Promise<User | null>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [token, setToken] = useState<string | null>(localStorage.getItem('token'))
  const [loading, setLoading] = useState(true)

  const clearSession = useCallback(() => {
    setToken(null)
    setUser(null)
    localStorage.removeItem('token')
    localStorage.removeItem('user')
    delete api.defaults.headers.common['Authorization']
  }, [])

  useEffect(() => {
    if (!token) {
      setLoading(false)
      return
    }

    let active = true
    api.defaults.headers.common['Authorization'] = `Bearer ${token}`
    const stored = localStorage.getItem('user')
    if (stored) {
      try {
        setUser(JSON.parse(stored) as User)
      } catch {
        localStorage.removeItem('user')
      }
    }

    api.get('/api/auth/me').then((response) => {
      if (!active) return
      const current = getApiData<{ user: User }>(response).user
      setUser(current)
      localStorage.setItem('user', JSON.stringify(current))
    }).catch(() => {
      if (active) clearSession()
    }).finally(() => {
      if (active) setLoading(false)
    })

    return () => { active = false }
  }, [token, clearSession])

  const login = useCallback(async (email: string, password: string): Promise<User> => {
    const response = await api.post('/api/auth/login', { email, password })
    const payload = getApiData<{ accessToken: string; user: User }>(response)
    setToken(payload.accessToken)
    setUser(payload.user)
    localStorage.setItem('token', payload.accessToken)
    localStorage.setItem('user', JSON.stringify(payload.user))
    api.defaults.headers.common['Authorization'] = `Bearer ${payload.accessToken}`
    return payload.user
  }, [])

  const logout = useCallback(async () => {
    try {
      await api.post('/api/auth/logout')
    } catch {
      // Local logout remains safe even if the server call fails.
    } finally {
      clearSession()
    }
  }, [clearSession])

  const refreshUser = useCallback(async (): Promise<User | null> => {
    try {
      const response = await api.get('/api/auth/me')
      const current = getApiData<{ user: User }>(response).user
      setUser(current)
      localStorage.setItem('user', JSON.stringify(current))
      return current
    } catch {
      clearSession()
      return null
    }
  }, [clearSession])

  return (
    <AuthContext.Provider value={{ user, token, loading, login, logout, clearSession, refreshUser }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
