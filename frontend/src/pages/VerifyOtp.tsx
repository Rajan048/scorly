import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { api, getApiErrorMessage } from '../services/api'
import { ArrowLeft, Loader2, ShieldCheck } from 'lucide-react'
import { usePageTitle } from '../hooks/usePageTitle'
import { useToast } from '../context/ToastContext'

export default function VerifyOtp() {
  usePageTitle('Verify OTP')
  const { showSuccess, showError } = useToast()
  const location = useLocation()
  const navigate = useNavigate()
  const [email, setEmail] = useState((location.state as { email?: string })?.email || '')
  const [otp, setOtp] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [cooldown, setCooldown] = useState(0)

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setInterval(() => setCooldown((value) => Math.max(0, value - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [cooldown])

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError('')
    setLoading(true)
    try {
      await api.post('/api/auth/verify-otp', { email: email.trim(), otp: otp.trim() })
      showSuccess('OTP verified. Choose a new password.')
      navigate('/reset-password', { state: { email: email.trim(), otp: otp.trim() } })
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Invalid or expired OTP. Please request a new code.')
      setError(msg)
      showError(msg)
    } finally {
      setLoading(false)
    }
  }

  const handleResend = async () => {
    setError('')
    setLoading(true)
    try {
      await api.post('/api/auth/forgot-password', { email: email.trim() })
      showSuccess('If an account exists, a new OTP has been sent.')
      setCooldown(60)
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Unable to resend the OTP right now.')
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
          <Link to="/" className="inline-block">
            <img src="/logo.jpg" alt="Scorely Logo" className="w-14 h-14 rounded-xl object-cover mx-auto mb-3 border border-slate-200" />
            <h1 className="font-display text-2xl font-bold text-slate-900">Verify OTP</h1>
          </Link>
          <p className="text-sm text-slate-500 mt-1">Enter the one-time code sent to your email</p>
        </div>

        <form onSubmit={handleSubmit} className="card space-y-5">
          {error && (
            <div role="alert" className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
              {error}
            </div>
          )}
          <div>
            <label htmlFor="verify-email" className="label-field">Email</label>
            <input
              id="verify-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="input-field"
              required
            />
          </div>
          <div>
            <label htmlFor="verify-otp" className="label-field">One-time code</label>
            <input
              id="verify-otp"
              type="text"
              inputMode="numeric"
              maxLength={8}
              autoComplete="one-time-code"
              value={otp}
              onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 8))}
              className="input-field tracking-[0.4em] text-center text-lg font-semibold"
              placeholder="000000"
              required
            />
          </div>
          <button type="submit" disabled={loading || otp.length < 6 || otp.length > 8} className="btn-primary w-full py-3">
            {loading ? <Loader2 size={18} className="animate-spin" /> : <><ShieldCheck size={18} /> Verify Code</>}
          </button>
          <div className="flex items-center justify-between text-sm">
            <Link to="/forgot-password" className="text-slate-500 hover:text-slate-900 inline-flex items-center gap-1">
              <ArrowLeft size={15} /> Back
            </Link>
            <button
              type="button"
              disabled={loading || cooldown > 0 || !email}
              onClick={handleResend}
              className="font-medium text-primary-600 hover:text-primary-700 disabled:text-slate-400 disabled:cursor-not-allowed"
            >
              {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend OTP'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
