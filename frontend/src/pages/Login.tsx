import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { Loader2, ArrowLeft, Eye, EyeOff } from 'lucide-react'
import { usePageTitle } from '../hooks/usePageTitle'
import { getApiErrorMessage } from '../services/api'

export default function Login() {
  usePageTitle('Login')
  const { showSuccess, showError } = useToast()
  const [searchParams] = useSearchParams()
  const expired = searchParams.get('expired') === '1'
  const changed = searchParams.get('changed') === '1'

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const { login } = useAuth()
  const navigate = useNavigate()

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError('')
    setLoading(true)
    try {
      const user = await login(email.trim(), password)
      showSuccess('Signed in successfully.')
      navigate(user.role === 'teacher' ? '/teacher' : user.role === 'platform_super_admin' ? '/platform' : '/admin', { replace: true })
    } catch (err: any) {
      const status = err.response?.status
      let msg = getApiErrorMessage(err, '')
      if (!msg) {
        if (!err.response || status === 502 || status === 504) {
          msg = 'Unable to reach the Node API. Please make sure it is running on port 8001.'
        } else if (status >= 500) {
          msg = 'Server error while signing in. Please try again later.'
        } else {
          msg = 'Invalid email or password.'
        }
      }
      setError(msg)
      showError(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <Link to="/" className="inline-block" title="Go to home">
            <img src="/logo.jpg" alt="Scorely Logo" className="w-14 h-14 rounded-xl object-cover mx-auto mb-3 border border-slate-200" />
            <h1 className="font-display text-2xl font-bold text-slate-900">Scorely</h1>
          </Link>
          <p className="text-slate-500 mt-1 text-sm">Sign in to your portal</p>
        </div>

        <form onSubmit={handleSubmit} className="card space-y-5">
          {(expired || changed) && !error && (
            <div role="status" className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 text-sm">
              {changed ? 'Your password was changed. Please sign in with your new credentials.' : 'Your session has expired. Please sign in again.'}
            </div>
          )}
          {error && (
            <div role="alert" className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="login-email" className="label-field">Email</label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="input-field"
              required
            />
          </div>

          <div>
            <label htmlFor="login-password" className="label-field">Password</label>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="input-field pr-11"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700"
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <button type="submit" disabled={loading} className="btn-primary w-full py-3">
            {loading ? <Loader2 size={18} className="animate-spin" /> : 'Sign In'}
          </button>

          <div className="text-center">
            <Link to="/forgot-password" className="text-sm font-medium text-primary-600 hover:text-primary-700">
              Forgot password?
            </Link>
          </div>
        </form>

        <div className="text-center mt-5">
          <Link to="/" className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-slate-900">
            <ArrowLeft size={16} /> Back to website
          </Link>
        </div>
      </div>
    </div>
  )
}
