import { createContext, useContext, useState, useEffect, ReactNode } from 'react'
import { api } from '../services/api'

interface User {
  id: string
  name: string
  email: string
  role: 'platform_super_admin' | 'institution_admin' | 'teacher'
  institutionId: string | null
}

interface AuthContextType {
  user: User | null
  token: string | null
  loading: boolean
  login: (email: string, password: string, role?: string) => Promise<User>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [token, setToken] = useState<string | null>(localStorage.getItem('token'))
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!token) {
      setLoading(false)
      return
    }

    api.defaults.headers.common['Authorization'] = `Bearer ${token}`
    const stored = localStorage.getItem('user')
    if (stored) {
      try {
        setUser(JSON.parse(stored) as User)
        setLoading(false)
        return
      } catch {
        localStorage.removeItem('user')
      }
    }

    api.get('/api/auth/me').then(({ data: body }) => {
      const payload = body.data ?? body
      const current = payload.user as User
      setUser(current)
      localStorage.setItem('user', JSON.stringify(current))
    }).catch(() => {
      setToken(null)
      setUser(null)
      localStorage.removeItem('token')
      localStorage.removeItem('user')
      delete api.defaults.headers.common['Authorization']
    }).finally(() => setLoading(false))
  }, [token])

  const login = async (email: string, password: string, _role?: string) => {
    const { data: body } = await api.post('/api/auth/login', { email, password })
    const payload = body.data ?? body
    const accessToken = payload.accessToken
    const userData = payload.user as User
    setToken(accessToken)
    setUser(userData)
    localStorage.setItem('token', accessToken)
    localStorage.setItem('user', JSON.stringify(userData))
    api.defaults.headers.common['Authorization'] = `Bearer ${accessToken}`
    return userData
  }

  const logout = async () => {
    try {
      await api.post('/api/auth/logout')
    } catch {
      // Local logout remains safe even if the server call fails.
    } finally {
      setToken(null)
      setUser(null)
      localStorage.removeItem('token')
      localStorage.removeItem('user')
      delete api.defaults.headers.common['Authorization']
    }
  }

  return (
    <AuthContext.Provider value={{ user, token, loading, login, logout }}>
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
