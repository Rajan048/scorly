import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, getApiData, getApiErrorMessage } from '../../services/api'
import { useToast } from '../../context/ToastContext'
import { formatDateTime } from '../../lib/format'
import type { Institution } from '../../lib/types'
import { KeyRound, Loader2 } from 'lucide-react'
import { ErrorState, LoadingBlock, PageHeader, StatusBadge } from '../../components/ui'

export default function AdminSettings() {
  const { showSuccess, showError } = useToast()
  const [institution, setInstitution] = useState<Institution | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({ name: '', slug: '', description: '', contactEmail: '' })

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await api.get('/api/institution/profile')
      const data = getApiData<{ institution: Institution }>(response).institution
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
  }, [showError])

  useEffect(() => { load() }, [load])

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    try {
      const response = await api.patch('/api/institution/profile', {
        name: form.name.trim(),
        slug: form.slug.trim().toLowerCase(),
        description: form.description.trim() || null,
        contactEmail: form.contactEmail.trim() || null,
      })
      const updated = getApiData<{ institution: Institution }>(response).institution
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
        title="Settings"
        description="Institution profile and account security"
        actions={
          <Link to="/change-password" className="btn-secondary">
            <KeyRound size={16} /> Change Password
          </Link>
        }
      />

      <div className="card max-w-2xl">
        <div className="flex items-center gap-2.5 mb-5">
          <h2 className="font-display text-base font-semibold text-slate-900">Institution Profile</h2>
          {institution && <StatusBadge status={institution.status} />}
        </div>
        {loading ? <LoadingBlock label="Loading profile…" /> : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <form onSubmit={save} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="settings-name" className="label-field">Institution Name</label>
                <input id="settings-name" className="input-field" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} minLength={2} maxLength={160} required />
              </div>
              <div>
                <label htmlFor="settings-slug" className="label-field">Slug</label>
                <input id="settings-slug" className="input-field" value={form.slug} onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))} pattern="[a-z0-9]+(-[a-z0-9]+)*" minLength={2} maxLength={80} required />
              </div>
            </div>
            <div>
              <label htmlFor="settings-email" className="label-field">Contact Email</label>
              <input id="settings-email" type="email" className="input-field" value={form.contactEmail} onChange={(e) => setForm((f) => ({ ...f, contactEmail: e.target.value }))} />
            </div>
            <div>
              <label htmlFor="settings-description" className="label-field">Description</label>
              <textarea id="settings-description" rows={3} className="input-field" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} maxLength={4000} />
            </div>
            {institution && <p className="text-xs text-slate-400">Created {formatDateTime(institution.createdAt)}</p>}
            <button type="submit" disabled={saving} className="btn-primary">
              {saving && <Loader2 size={16} className="animate-spin" />}
              Save Profile
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
