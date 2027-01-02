import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, getApiErrorMessage } from '../services/api'
import { Mail, Loader2, ArrowLeft } from 'lucide-react'
import { usePageTitle } from '../hooks/usePageTitle'
import { useToast } from '../context/ToastContext'

const GENERIC_MESSAGE = 'If an account exists for this email, password reset instructions will be sent.'
const RESEND_COOLDOWN_SECONDS = 60
const MAX_RESENDS = 5

export default function ForgotPassword() {
  usePageTitle('Forgot Password')
  const { showError } = useToast()

  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [resends, setResends] = useState(0)

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setInterval(() => setCooldown((value) => Math.max(0, value - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [cooldown])

  const sendOtp = async (isResend = false) => {
    setError('')
    setLoading(true)
    try {
      await api.post('/api/auth/forgot-password', { email: email.trim() })
      setSent(true)
      if (isResend) setResends((value) => value + 1)
      setCooldown(RESEND_COOLDOWN_SECONDS)
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Unable to send reset instructions right now. Please try again later.')
      setError(msg)
      showError(msg)
    } finally {
      setLoading(false)
    }
  }

  if (sent) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-12">
        <div className="w-full max-w-md card text-center">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-primary-50 border border-primary-100 text-primary-600 mb-4">
            <Mail size={28} />
          </div>
          <h2 className="font-display text-xl font-semibold text-slate-900">Check your email</h2>
          <p className="text-sm text-slate-600 mt-2">{GENERIC_MESSAGE}</p>
          <p className="text-xs text-slate-400 mt-1">OTP codes expire after 10 minutes.</p>
          <div className="flex flex-col gap-2.5 mt-6">
            <Link
              to="/verify-otp"
              state={{ email }}
              className="btn-primary w-full"
            >
              Verify OTP
            </Link>
            <Link to="/reset-password" state={{ email }} className="btn-secondary w-full">
              I already have an OTP
            </Link>
            <button
              type="button"
              disabled={loading || cooldown > 0 || resends >= MAX_RESENDS - 1}
              onClick={() => sendOtp(true)}
              className="text-sm font-medium text-primary-600 hover:text-primary-700 disabled:text-slate-400 disabled:cursor-not-allowed py-1"
            >
              {cooldown > 0
                ? `Resend available in ${cooldown}s`
                : resends >= MAX_RESENDS - 1
                  ? 'Resend limit reached for this request'
                  : 'Resend OTP'}
            </button>
          </div>
          <Link to="/login" className="flex items-center justify-center gap-2 mt-5 text-sm text-slate-500 hover:text-slate-900">
            <ArrowLeft size={16} /> Back to login
          </Link>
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
            <h2 className="font-display text-xl font-bold text-slate-900">Scorely</h2>
          </Link>
          <h1 className="font-display text-2xl font-bold text-slate-900 mt-3">Forgot Password</h1>
          <p className="text-sm text-slate-500 mt-1">Enter your account email to receive a one-time code</p>
        </div>

        <form onSubmit={(event) => { event.preventDefault(); sendOtp() }} className="card space-y-5">
          {error && (
            <div role="alert" className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
              {error}
            </div>
          )}
          <div>
            <label htmlFor="forgot-email" className="label-field">Email</label>
            <input
              id="forgot-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="input-field"
              required
            />
          </div>
          <button type="submit" disabled={loading} className="btn-primary w-full py-3">
            {loading ? <Loader2 size={18} className="animate-spin" /> : 'Send OTP'}
          </button>
          <Link to="/login" className="flex items-center justify-center gap-2 text-sm text-slate-500 hover:text-slate-900">
            <ArrowLeft size={16} /> Back to login
          </Link>
        </form>
      </div>
    </div>
  )
}
