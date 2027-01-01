import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { Loader2, ArrowLeft } from 'lucide-react'
import { usePageTitle } from '../hooks/usePageTitle'
import { getApiErrorMessage } from '../services/api'

export default function Login() {
  usePageTitle('Login')
  const { showSuccess, showError } = useToast()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState('admin')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const { login } = useAuth()
  const navigate = useNavigate()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const user = await login(email, password, role)
      showSuccess('Signed in successfully! Welcome back.')
      const targetRole = user.role
      navigate(targetRole === 'institution_admin' || targetRole === 'platform_super_admin' ? '/admin' : '/teacher')
    } catch (err: any) {
      const status = err.response?.status
      let msg = getApiErrorMessage(err, '')
      if (!msg) {
        if (!err.response || status === 502 || status === 504) {
          msg = 'Unable to reach the server. Please make sure the Node API is running on port 8001.'
        } else if (status >= 500) {
          msg = 'Server error while signing in. Please check the backend/database connection.'
        } else {
          msg = 'Invalid credentials or role selection. Please check and try again.'
        }
      }
      setError(msg)
      showError(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-100 via-white to-slate-100 px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <Link to="/" className="inline-block group transition-transform hover:scale-105 mb-2" title="Go to home">
            <img src="/logo.jpg" alt="Scorely Logo" className="w-16 h-16 rounded-2xl object-cover mx-auto mb-3 shadow-md border border-slate-100 group-hover:shadow-lg transition-shadow" />
            <h1 className="font-display text-2xl font-bold text-slate-900 group-hover:text-primary-600 transition-colors">Scorely</h1>
          </Link>
          <p className="text-slate-500 mt-1">Sign in to your account</p>
        </div>

        <form onSubmit={handleSubmit} className="card space-y-5">
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-600 text-sm">
              {error}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Email / Username</label>
            <input
              type="text"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input-field"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="input-field"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Role</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="input-field"
            >
              <option value="institution_admin">Institution Admin</option>
              <option value="platform_super_admin">Platform Admin</option>
              <option value="teacher">Teacher</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="btn-primary w-full flex items-center justify-center gap-2 py-3"
          >
            {loading ? <Loader2 size={20} className="animate-spin" /> : 'Sign In'}
          </button>

          <Link
            to="/forgot-password"
            className="block text-center text-sm text-primary-600 hover:text-primary-700 transition font-medium"
          >
            Forgot password?
          </Link>
        </form>

        <div className="text-center mt-4">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-slate-500 hover:text-slate-900 transition text-sm font-medium"
          >
            <ArrowLeft size={16} />
            Back to website
          </Link>
        </div>
      </div>
    </div>
  )
}
