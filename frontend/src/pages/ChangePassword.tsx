import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, getApiErrorMessage } from '../services/api'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { Loader2, ArrowLeft } from 'lucide-react'
import { usePageTitle } from '../hooks/usePageTitle'
import { isStrongPassword } from '../lib/format'
import { PageHeader, PasswordRules } from '../components/ui'

export default function ChangePassword() {
  usePageTitle('Change Password')
  const { clearSession } = useAuth()
  const { showSuccess, showError } = useToast()
  const navigate = useNavigate()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError('')
    if (newPassword !== confirmPassword) {
      const msg = 'New passwords do not match.'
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
      await api.post('/api/auth/change-password', { currentPassword, newPassword })
      clearSession()
      showSuccess('Password changed. Please sign in again.')
      navigate('/login?changed=1', { replace: true })
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Unable to change password.')
      setError(msg)
      showError(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-6 max-w-xl">
      <PageHeader
        title="Change Password"
        description="Updating your password signs out all active sessions."
        actions={
          <button type="button" onClick={() => navigate(-1)} className="btn-secondary">
            <ArrowLeft size={16} /> Back
          </button>
        }
      />
      <form onSubmit={handleSubmit} className="card space-y-5">
        {error && (
          <div role="alert" className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
            {error}
          </div>
        )}
        <div>
          <label htmlFor="current-password" className="label-field">Current Password</label>
          <input
            id="current-password"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            className="input-field"
            required
          />
        </div>
        <div>
          <label htmlFor="new-password" className="label-field">New Password</label>
          <input
            id="new-password"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            className="input-field"
            required
          />
          <PasswordRules password={newPassword} />
        </div>
        <div>
          <label htmlFor="confirm-password" className="label-field">Confirm New Password</label>
          <input
            id="confirm-password"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            className="input-field"
            required
          />
        </div>
        <button type="submit" disabled={loading || newPassword === currentPassword} className="btn-primary">
          {loading ? <Loader2 size={17} className="animate-spin" /> : 'Update Password'}
        </button>
      </form>
    </div>
  )
}
