import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { api, getApiErrorMessage } from '../services/api'
import { KeyRound, Loader2, ArrowLeft, Eye, EyeOff } from 'lucide-react'
import { usePageTitle } from '../hooks/usePageTitle'
import { useToast } from '../context/ToastContext'
import { isStrongPassword } from '../lib/format'
import { PasswordRules } from '../components/ui'

export default function ResetPassword() {
  usePageTitle('Reset Password')
  const { showSuccess, showError } = useToast()

  const location = useLocation()
  const navigate = useNavigate()
  const state = (location.state as { email?: string; otp?: string }) || {}
  const [email, setEmail] = useState(state.email || '')
  const [otp, setOtp] = useState(state.otp || '')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [success, setSuccess] = useState(false)

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError('')
    if (newPassword !== confirmPassword) {
      const msg = 'Passwords do not match.'
      setError(msg)
      showError(msg)
      return
    }
    if (!isStrongPassword(newPassword)) {
      const msg = 'Please satisfy all password requirements below.'
      setError(msg)
      showError(msg)
      return
    }
    setLoading(true)
    try {
      await api.post('/api/auth/reset-password', {
        email: email.trim(),
        otp: otp.trim(),
        newPassword,
      })
      setSuccess(true)
      showSuccess('Password reset successfully. Please sign in.')
      window.setTimeout(() => navigate('/login', { replace: true }), 1500)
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
      <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-12">
        <div className="w-full max-w-md card text-center">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-600 mb-4">
            <KeyRound size={28} />
          </div>
          <h2 className="font-display text-xl font-semibold text-slate-900">Password Reset</h2>
          <p className="text-sm text-slate-600 mt-2">Redirecting to sign in…</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <Link to="/" className="inline-block">
            <img src="/logo.jpg" alt="Scorely Logo" className="w-14 h-14 rounded-xl object-cover mx-auto mb-3 border border-slate-200" />
            <h1 className="font-display text-2xl font-bold text-slate-900">Reset Password</h1>
          </Link>
          <p className="text-sm text-slate-500 mt-1">Enter your OTP and choose a strong new password</p>
        </div>

        <form onSubmit={handleSubmit} className="card space-y-5">
          {error && (
            <div role="alert" className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
              {error}
            </div>
          )}
          <div>
            <label htmlFor="reset-email" className="label-field">Email</label>
            <input
              id="reset-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="input-field"
              required
            />
          </div>
          <div>
            <label htmlFor="reset-otp" className="label-field">One-time code</label>
            <input
              id="reset-otp"
              type="text"
              inputMode="numeric"
              maxLength={8}
              autoComplete="one-time-code"
              value={otp}
              onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 8))}
              className="input-field tracking-[0.4em] text-center font-semibold"
              placeholder="000000"
              required
            />
          </div>
          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="reset-password" className="label-field mb-0">New Password</label>
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                className="text-xs text-primary-600 hover:text-primary-700 inline-flex items-center gap-1"
              >
                {showPassword ? <EyeOff size={13} /> : <Eye size={13} />}
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
            <input
              id="reset-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              className="input-field mt-1.5"
              required
            />
            <PasswordRules password={newPassword} />
          </div>
          <div>
            <label htmlFor="reset-confirm" className="label-field">Confirm Password</label>
            <input
              id="reset-confirm"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className="input-field"
              required
            />
          </div>
          <button type="submit" disabled={loading || otp.length < 6 || otp.length > 8} className="btn-primary w-full py-3">
            {loading ? <Loader2 size={18} className="animate-spin" /> : 'Reset Password'}
          </button>
          <div className="flex items-center justify-between text-sm">
            <Link to="/login" className="text-slate-500 hover:text-slate-900 inline-flex items-center gap-1">
              <ArrowLeft size={15} /> Back to login
            </Link>
            <Link to="/verify-otp" className="font-medium text-primary-600 hover:text-primary-700">
              Verify OTP first
            </Link>
          </div>
        </form>
      </div>
    </div>
  )
}
