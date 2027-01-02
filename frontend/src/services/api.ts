import axios from 'axios'

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim().replace(/\/+$/, '') || ''

export const api = axios.create({
  baseURL: apiBaseUrl,
})

api.interceptors.request.use((config) => {
  if (!config.headers.Authorization) {
    const token = localStorage.getItem('token')
    if (token) config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

export function getApiData<T>(response: { data?: unknown }): T {
  const body = response.data as { data?: T } | T
  if (body && typeof body === 'object' && 'data' in body) return (body as { data: T }).data
  return body as T
}

export function getApiErrorMessage(error: any, fallback: string): string {
  const body = error?.response?.data
  return body?.error?.message || body?.message || body?.detail || fallback
}

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const isAuthRoute = error.config?.url?.includes('/api/auth/login')
    if (error.response?.status === 401 && !isAuthRoute && !window.location.pathname.startsWith('/login')) {
      localStorage.removeItem('token')
      localStorage.removeItem('user')
      delete api.defaults.headers.common['Authorization']
      window.location.assign('/login?expired=1')
    }
    return Promise.reject(error)
  }
)
