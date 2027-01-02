import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, getApiData, getApiErrorMessage } from '../../services/api'
import { useToast } from '../../context/ToastContext'
import { formatDate, isStrongPassword } from '../../lib/format'
import type { Institution, PaginationMeta } from '../../lib/types'
import {
  ConfirmDialog, EmptyState, ErrorState, LoadingBlock, Modal, PageHeader,
  Pagination, PasswordRules, SearchInput, StatusBadge,
} from '../../components/ui'
import { BarChart3, Building2, Loader2, Pencil, Plus } from 'lucide-react'

const PAGE_SIZE = 20

export default function Institutions() {
  const { showSuccess, showError } = useToast()
  const [institutions, setInstitutions] = useState<Institution[]>([])
  const [pagination, setPagination] = useState<PaginationMeta | null>(null)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [statusAction, setStatusAction] = useState<{ institution: Institution; nextStatus: 'active' | 'suspended' } | null>(null)
  const [editing, setEditing] = useState<Institution | null>(null)
  const [showProvision, setShowProvision] = useState(false)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [provisionForm, setProvisionForm] = useState({
    name: '', slug: '', adminName: '', adminEmail: '', adminPassword: '',
  })
  const [editForm, setEditForm] = useState({ name: '', slug: '', description: '', contactEmail: '' })

  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(searchInput.trim()); setPage(1) }, 300)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await api.get('/api/platform/institutions', {
        params: {
          page,
          pageSize: PAGE_SIZE,
          ...(search ? { search } : {}),
          ...(statusFilter ? { status: statusFilter } : {}),
        },
      })
      const payload = getApiData<{ institutions: Institution[]; pagination: PaginationMeta }>(response)
      setInstitutions(payload.institutions ?? [])
      setPagination(payload.pagination)
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Failed to load institutions.')
      setError(msg)
      showError(msg)
    } finally {
      setLoading(false)
    }
  }, [page, search, statusFilter, showError])

  useEffect(() => { load() }, [load])

  const provision = async (event: React.FormEvent) => {
    event.preventDefault()
    setFormError('')
    if (!isStrongPassword(provisionForm.adminPassword)) {
      const msg = 'Please satisfy all password requirements below.'
      setFormError(msg)
      showError(msg)
      return
    }
    setSaving(true)
    try {
      await api.post('/api/platform/institutions', {
        institution: { name: provisionForm.name.trim(), slug: provisionForm.slug.trim().toLowerCase() },
        admin: {
          name: provisionForm.adminName.trim(),
          email: provisionForm.adminEmail.trim(),
          password: provisionForm.adminPassword,
        },
      })
      showSuccess('Institution and administrator account created.')
      setShowProvision(false)
      setProvisionForm({ name: '', slug: '', adminName: '', adminEmail: '', adminPassword: '' })
      setPage(1)
      await load()
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Failed to provision institution.')
      setFormError(msg)
      showError(msg)
    } finally {
      setSaving(false)
    }
  }

  const openEdit = (institution: Institution) => {
    setEditing(institution)
    setEditForm({
      name: institution.name,
      slug: institution.slug,
      description: institution.description ?? '',
      contactEmail: institution.contactEmail ?? '',
    })
    setFormError('')
  }

  const saveEdit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!editing) return
    setSaving(true)
    setFormError('')
    try {
      await api.patch(`/api/platform/institutions/${editing.id}`, {
        name: editForm.name.trim(),
        slug: editForm.slug.trim().toLowerCase(),
        description: editForm.description.trim() || null,
        contactEmail: editForm.contactEmail.trim() || null,
      })
      showSuccess('Institution updated.')
      setEditing(null)
      await load()
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Failed to update institution.')
      setFormError(msg)
      showError(msg)
    } finally {
      setSaving(false)
    }
  }

  const confirmStatus = async () => {
    if (!statusAction) return
    setBusyId(statusAction.institution.id)
    try {
      await api.patch(`/api/platform/institutions/${statusAction.institution.id}/status`, {
        status: statusAction.nextStatus,
      })
      showSuccess(`Institution ${statusAction.nextStatus === 'active' ? 'activated' : 'suspended'}.`)
      setStatusAction(null)
      await load()
    } catch (err: any) {
      showError(getApiErrorMessage(err, 'Failed to update institution status.'))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Institutions"
        description="Provision institutions and manage their platform status"
        actions={
          <button type="button" onClick={() => { setFormError(''); setShowProvision(true) }} className="btn-primary">
            <Plus size={17} /> Provision Institution
          </button>
        }
      />

      <div className="card">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
          <div className="flex flex-col sm:flex-row gap-3">
            <SearchInput value={searchInput} onChange={setSearchInput} placeholder="Search name or slug…" />
            <select
              className="input-field sm:w-44"
              value={statusFilter}
              onChange={(event) => { setStatusFilter(event.target.value); setPage(1) }}
              aria-label="Filter by status"
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
            </select>
          </div>
          {pagination && <span className="text-xs text-slate-500">{pagination.total} institution(s)</span>}
        </div>

        {loading ? <LoadingBlock label="Loading institutions…" /> : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : institutions.length === 0 ? (
          <EmptyState
            icon={<Building2 size={36} />}
            title={search || statusFilter ? 'No matching institutions' : 'No institutions yet'}
            description="Provision an institution and its first administrator to get started."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="border-b border-slate-200">
                  <tr>
                    <th className="table-header">Name</th>
                    <th className="table-header">Slug</th>
                    <th className="table-header">Created</th>
                    <th className="table-header">Status</th>
                    <th className="table-header text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {institutions.map((inst) => (
                    <tr key={inst.id} className="hover:bg-slate-50/60">
                      <td className="table-cell font-medium text-slate-900">{inst.name}</td>
                      <td className="table-cell font-mono text-xs text-slate-500">{inst.slug}</td>
                      <td className="table-cell">{formatDate(inst.createdAt)}</td>
                      <td className="table-cell"><StatusBadge status={inst.status} /></td>
                      <td className="table-cell text-right whitespace-nowrap">
                        <Link
                          to={`/platform/analytics?institutionId=${inst.id}`}
                          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100"
                        >
                          <BarChart3 size={14} /> Analytics
                        </Link>
                        <button
                          type="button"
                          onClick={() => openEdit(inst)}
                          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100"
                        >
                          <Pencil size={14} /> Edit
                        </button>
                        <button
                          type="button"
                          disabled={busyId === inst.id}
                          onClick={() => setStatusAction({
                            institution: inst,
                            nextStatus: inst.status === 'active' ? 'suspended' : 'active',
                          })}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-medium ${
                            inst.status === 'active'
                              ? 'text-rose-600 hover:bg-rose-50'
                              : 'text-emerald-700 hover:bg-emerald-50'
                          } disabled:opacity-50`}
                        >
                          {inst.status === 'active' ? 'Suspend' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {pagination && <Pagination pagination={pagination} onChange={setPage} />}
          </>
        )}
      </div>

      {showProvision && (
        <Modal title="Provision Institution" description="Creates the institution and its first administrator account." onClose={() => setShowProvision(false)} wide>
          {formError && <div role="alert" className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">{formError}</div>}
          <form onSubmit={provision} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="prov-name" className="label-field">Institution Name</label>
                <input id="prov-name" className="input-field" value={provisionForm.name} onChange={(e) => setProvisionForm((f) => ({ ...f, name: e.target.value }))} minLength={2} maxLength={160} required />
              </div>
              <div>
                <label htmlFor="prov-slug" className="label-field">Slug</label>
                <input id="prov-slug" className="input-field" value={provisionForm.slug} onChange={(e) => setProvisionForm((f) => ({ ...f, slug: e.target.value }))} pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="my-college" minLength={2} maxLength={80} required />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="prov-admin-name" className="label-field">Administrator Name</label>
                <input id="prov-admin-name" className="input-field" value={provisionForm.adminName} onChange={(e) => setProvisionForm((f) => ({ ...f, adminName: e.target.value }))} minLength={2} maxLength={120} required />
              </div>
              <div>
                <label htmlFor="prov-admin-email" className="label-field">Administrator Email</label>
                <input id="prov-admin-email" type="email" className="input-field" value={provisionForm.adminEmail} onChange={(e) => setProvisionForm((f) => ({ ...f, adminEmail: e.target.value }))} required />
              </div>
            </div>
            <div>
              <label htmlFor="prov-admin-password" className="label-field">Administrator Password</label>
              <input id="prov-admin-password" type="password" autoComplete="new-password" className="input-field" value={provisionForm.adminPassword} onChange={(e) => setProvisionForm((f) => ({ ...f, adminPassword: e.target.value }))} required />
              <PasswordRules password={provisionForm.adminPassword} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowProvision(false)} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={saving} className="btn-primary">
                {saving && <Loader2 size={16} className="animate-spin" />}
                Provision Institution
              </button>
            </div>
          </form>
        </Modal>
      )}

      {editing && (
        <Modal title={`Edit ${editing.name}`} onClose={() => setEditing(null)}>
          {formError && <div role="alert" className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">{formError}</div>}
          <form onSubmit={saveEdit} className="space-y-4">
            <div>
              <label htmlFor="edit-inst-name" className="label-field">Institution Name</label>
              <input id="edit-inst-name" className="input-field" value={editForm.name} onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))} minLength={2} maxLength={160} required />
            </div>
            <div>
              <label htmlFor="edit-inst-slug" className="label-field">Slug</label>
              <input id="edit-inst-slug" className="input-field" value={editForm.slug} onChange={(e) => setEditForm((f) => ({ ...f, slug: e.target.value }))} pattern="[a-z0-9]+(-[a-z0-9]+)*" minLength={2} maxLength={80} required />
            </div>
            <div>
              <label htmlFor="edit-inst-email" className="label-field">Contact Email</label>
              <input id="edit-inst-email" type="email" className="input-field" value={editForm.contactEmail} onChange={(e) => setEditForm((f) => ({ ...f, contactEmail: e.target.value }))} />
            </div>
            <div>
              <label htmlFor="edit-inst-desc" className="label-field">Description</label>
              <textarea id="edit-inst-desc" rows={3} className="input-field" value={editForm.description} onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))} maxLength={4000} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditing(null)} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={saving} className="btn-primary">
                {saving && <Loader2 size={16} className="animate-spin" />}
                Save Changes
              </button>
            </div>
          </form>
        </Modal>
      )}

      {statusAction && (
        <ConfirmDialog
          title={`${statusAction.nextStatus === 'active' ? 'Activate' : 'Suspend'} ${statusAction.institution.name}?`}
          message={statusAction.nextStatus === 'active'
            ? 'Users in this institution will be able to sign in again.'
            : 'Suspending an institution blocks its users from signing in and evaluating answer sheets.'}
          confirmLabel={statusAction.nextStatus === 'active' ? 'Activate' : 'Suspend'}
          danger={statusAction.nextStatus === 'suspended'}
          busy={busyId === statusAction.institution.id}
          onCancel={() => setStatusAction(null)}
          onConfirm={confirmStatus}
        />
      )}
    </div>
  )
}
