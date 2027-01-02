import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, getApiData, getApiErrorMessage } from '../services/api'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { Loader2, KeyRound, Building2 } from 'lucide-react'
import { usePageTitle } from '../hooks/usePageTitle'
import { formatDateTime, titleCase } from '../lib/format'
import { ErrorState, LoadingBlock, PageHeader, StatusBadge } from '../components/ui'

interface InstitutionProfile {
  id: string
  name: string
  slug: string
  description: string | null
  contactEmail: string | null
  status: string
  createdAt: string
}

export default function Profile() {
  usePageTitle('Profile')
  const { user } = useAuth()
  const { showSuccess, showError } = useToast()
  const [institution, setInstitution] = useState<InstitutionProfile | null>(null)
  const [loading, setLoading] = useState(user?.role === 'institution_admin')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({ name: '', slug: '', description: '', contactEmail: '' })

  const loadInstitution = useCallback(async () => {
    if (user?.role !== 'institution_admin') return
    setLoading(true)
    setError('')
    try {
      const response = await api.get('/api/institution/profile')
      const data = getApiData<{ institution: InstitutionProfile }>(response).institution
      setInstitution(data)
      setForm({
        name: data.name,
        slug: data.slug,
        description: data.description ?? '',
        contactEmail: data.contactEmail ?? '',
      })
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Failed to load institution profile.')
      setError(msg)
      showError(msg)
    } finally {
      setLoading(false)
    }
  }, [user?.role, showError])

  useEffect(() => { loadInstitution() }, [loadInstitution])

  const saveInstitution = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    try {
      const response = await api.patch('/api/institution/profile', {
        name: form.name.trim(),
        slug: form.slug.trim(),
        description: form.description.trim() || null,
        contactEmail: form.contactEmail.trim() || null,
      })
      const updated = getApiData<{ institution: InstitutionProfile }>(response).institution
      setInstitution(updated)
      showSuccess('Institution profile updated.')
    } catch (err: any) {
      showError(getApiErrorMessage(err, 'Failed to update institution profile.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Profile"
        description="Your account details and security settings"
        actions={
          <Link to="/change-password" className="btn-secondary">
            <KeyRound size={16} /> Change Password
          </Link>
        }
      />

      <div className="card max-w-2xl">
        <h2 className="font-display text-base font-semibold text-slate-900">Account</h2>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Name</dt>
            <dd className="text-sm text-slate-900 mt-1">{user?.name ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Email</dt>
            <dd className="text-sm text-slate-900 mt-1">{user?.email ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Role</dt>
            <dd className="text-sm text-slate-900 mt-1">{titleCase(user?.role)}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Institution ID</dt>
            <dd className="text-sm text-slate-500 mt-1 font-mono text-xs">{user?.institutionId ?? 'Platform-wide'}</dd>
          </div>
        </dl>
      </div>

      {user?.role === 'institution_admin' && (
        <div className="card max-w-2xl">
          <div className="flex items-center gap-2 mb-4">
            <Building2 size={18} className="text-primary-600" />
            <h2 className="font-display text-base font-semibold text-slate-900">Institution Profile</h2>
            {institution && <StatusBadge status={institution.status} />}
          </div>
          {loading ? (
            <LoadingBlock label="Loading institution profile…" />
          ) : error ? (
            <ErrorState message={error} onRetry={loadInstitution} />
          ) : (
            <form onSubmit={saveInstitution} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="inst-name" className="label-field">Institution Name</label>
                  <input
                    id="inst-name"
                    className="input-field"
                    value={form.name}
                    onChange={(event) => setForm((f) => ({ ...f, name: event.target.value }))}
                    minLength={2}
                    maxLength={160}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="inst-slug" className="label-field">Slug</label>
                  <input
                    id="inst-slug"
                    className="input-field"
                    value={form.slug}
                    onChange={(event) => setForm((f) => ({ ...f, slug: event.target.value }))}
                    pattern="[a-z0-9]+(-[a-z0-9]+)*"
                    minLength={2}
                    maxLength={80}
                    required
                  />
                </div>
              </div>
              <div>
                <label htmlFor="inst-email" className="label-field">Contact Email</label>
                <input
                  id="inst-email"
                  type="email"
                  className="input-field"
                  value={form.contactEmail}
                  onChange={(event) => setForm((f) => ({ ...f, contactEmail: event.target.value }))}
                />
              </div>
              <div>
                <label htmlFor="inst-desc" className="label-field">Description</label>
                <textarea
                  id="inst-desc"
                  rows={3}
                  className="input-field"
                  value={form.description}
                  onChange={(event) => setForm((f) => ({ ...f, description: event.target.value }))}
                  maxLength={4000}
                />
              </div>
              {institution && (
                <p className="text-xs text-slate-400">Created {formatDateTime(institution.createdAt)}</p>
              )}
              <button type="submit" disabled={saving} className="btn-primary">
                {saving && <Loader2 size={16} className="animate-spin" />}
                Save Profile
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  )
}
