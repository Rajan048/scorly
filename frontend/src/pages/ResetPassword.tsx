import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { api, getApiErrorMessage } from '../services/api'
import { KeyRound, Loader2, ArrowLeft } from 'lucide-react'
import { usePageTitle } from '../hooks/usePageTitle'
import { useToast } from '../context/ToastContext'

export default function ResetPassword() {
  usePageTitle('Reset Password')
  const { showSuccess, showError } = useToast()

  const location = useLocation()
  const navigate = useNavigate()
  const email = (location.state as { email?: string })?.email || ''
  const [otp, setOtp] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [success, setSuccess] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (newPassword !== confirmPassword) {
      const msg = 'Passwords do not match'
      setError(msg)
      showError(msg)
      return
    }
    if (newPassword.length < 6) {
      const msg = 'Password must be at least 6 characters long'
      setError(msg)
      showError(msg)
      return
    }
    setLoading(true)
    try {
      await api.post('/api/auth/reset-password', {
        email,
        otp,
        newPassword,
      })
      setSuccess(true)
      showSuccess('Password reset successfully! Redirecting to login...')
      setTimeout(() => navigate('/login'), 2000)
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Failed to reset password. Please verify the OTP and try again.')
      setError(msg)
      showError(msg)
    } finally {
      setLoading(false)
    }
  }

  if (success) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-100 via-white to-slate-100 px-4">
        <div className="w-full max-w-md card text-center">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-green-50 border border-green-200 text-green-600 mb-4 shadow-sm">
            <KeyRound size={32} />
          </div>
          <h2 className="font-display text-xl font-semibold text-slate-900">Password Reset</h2>
          <p className="text-slate-500 mt-2">Your password has been reset. Redirecting to login...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-100 via-white to-slate-100 px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <Link to="/" className="inline-block group transition-transform hover:scale-105 mb-3" title="Go to home">
            <img src="/logo.jpg" alt="Scorely Logo" className="w-16 h-16 rounded-2xl object-cover mx-auto mb-3 shadow-md border border-slate-100 group-hover:shadow-lg transition-shadow" />
            <h2 className="font-display text-xl font-bold text-slate-900 group-hover:text-primary-600 transition-colors">Scorely</h2>
          </Link>
          <h1 className="font-display text-2xl font-bold text-slate-900 mt-2">Reset Password</h1>
          <p className="text-slate-500 mt-1">Enter OTP and new password</p>
        </div>

        <form onSubmit={handleSubmit} className="card space-y-5">
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-600 text-sm">
              {error}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Email</label>
            <input
              type="email"
              value={email}
              readOnly
              className="input-field bg-slate-50 border-slate-200 opacity-85 text-slate-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">OTP</label>
            <input
              type="text"
              value={otp}
              onChange={(e) => setOtp(e.target.value)}
              className="input-field"
              maxLength={6}
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">New Password</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="input-field"
              minLength={6}
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Confirm Password</label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="input-field"
              minLength={6}
              required
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="btn-primary w-full flex items-center justify-center gap-2 py-3"
          >
            {loading ? <Loader2 size={20} className="animate-spin" /> : 'Reset Password'}
          </button>

          <Link to="/login" className="flex items-center justify-center gap-2 text-slate-500 hover:text-slate-900 transition">
            <ArrowLeft size={16} />
            Back to login
          </Link>
        </form>
      </div>
    </div>
  )
}
