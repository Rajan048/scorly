import { useCallback, useEffect, useState } from 'react'
import { api, getApiData, getApiErrorMessage } from '../../services/api'
import { useToast } from '../../context/ToastContext'
import { formatDate, isStrongPassword } from '../../lib/format'
import type { PaginationMeta, UserManagementView } from '../../lib/types'
import {
  ConfirmDialog, EmptyState, ErrorState, LoadingBlock, Modal, PageHeader,
  Pagination, PasswordRules, SearchInput, StatusBadge,
} from '../../components/ui'
import { Loader2, LogOut, Plus, ShieldOff, UserCheck, Users } from 'lucide-react'

const PAGE_SIZE = 20

export default function Teachers() {
  const { showSuccess, showError } = useToast()
  const [teachers, setTeachers] = useState<UserManagementView[]>([])
  const [pagination, setPagination] = useState<PaginationMeta | null>(null)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [action, setAction] = useState<{
    type: 'status' | 'revoke'
    teacher: UserManagementView
    nextStatus?: 'active' | 'disabled'
  } | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [formError, setFormError] = useState('')
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState({ name: '', email: '', password: '' })

  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(searchInput.trim()); setPage(1) }, 300)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await api.get('/api/institution/teachers', {
        params: {
          page,
          pageSize: PAGE_SIZE,
          ...(search ? { search } : {}),
          ...(statusFilter ? { status: statusFilter } : {}),
        },
      })
      const payload = getApiData<{ teachers: UserManagementView[]; pagination: PaginationMeta }>(response)
      setTeachers(payload.teachers ?? [])
      setPagination(payload.pagination)
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Failed to load teachers.')
      setError(msg)
      showError(msg)
    } finally {
      setLoading(false)
    }
  }, [page, search, statusFilter, showError])

  useEffect(() => { load() }, [load])

  const createTeacher = async (event: React.FormEvent) => {
    event.preventDefault()
    setFormError('')
    if (!isStrongPassword(form.password)) {
      const msg = 'Please satisfy all password requirements below.'
      setFormError(msg)
      showError(msg)
      return
    }
    setCreating(true)
    try {
      await api.post('/api/auth/register', {
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
      })
      showSuccess('Teacher account created.')
      setShowCreate(false)
      setForm({ name: '', email: '', password: '' })
      setPage(1)
      await load()
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Failed to create teacher account.')
      setFormError(msg)
      showError(msg)
    } finally {
      setCreating(false)
    }
  }

  const confirmAction = async () => {
    if (!action) return
    setBusyId(action.teacher.id)
    try {
      if (action.type === 'status' && action.nextStatus) {
        await api.patch(`/api/institution/users/${action.teacher.id}/status`, { status: action.nextStatus })
        showSuccess(`Teacher ${action.nextStatus === 'active' ? 'enabled' : 'disabled'}.`)
      } else {
        await api.post(`/api/institution/users/${action.teacher.id}/revoke-sessions`)
        showSuccess('All active sessions for this teacher were revoked.')
      }
      setAction(null)
      await load()
    } catch (err: any) {
      showError(getApiErrorMessage(err, 'Action failed.'))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Teachers"
        description="Manage teacher accounts and active sessions within your institution"
        actions={
          <button type="button" onClick={() => { setFormError(''); setShowCreate(true) }} className="btn-primary">
            <Plus size={17} /> Add Teacher
          </button>
        }
      />

      <div className="card">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
          <div className="flex flex-col sm:flex-row gap-3">
            <SearchInput value={searchInput} onChange={setSearchInput} placeholder="Search name or email…" />
            <select
              className="input-field sm:w-44"
              value={statusFilter}
              onChange={(event) => { setStatusFilter(event.target.value); setPage(1) }}
              aria-label="Filter by status"
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
            </select>
          </div>
          {pagination && <span className="text-xs text-slate-500">{pagination.total} teacher(s)</span>}
        </div>

        {loading ? <LoadingBlock label="Loading teachers…" /> : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : teachers.length === 0 ? (
          <EmptyState
            icon={<Users size={36} />}
            title={search || statusFilter ? 'No matching teachers' : 'No teachers yet'}
            description="Create a teacher account to let an educator sign in to this institution."
            action={!search && !statusFilter ? (
              <button type="button" onClick={() => setShowCreate(true)} className="btn-primary"><Plus size={16} /> Add Teacher</button>
            ) : undefined}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="border-b border-slate-200">
                  <tr>
                    <th className="table-header">Name</th>
                    <th className="table-header">Email</th>
                    <th className="table-header">Status</th>
                    <th className="table-header">Created</th>
                    <th className="table-header text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {teachers.map((teacher) => (
                    <tr key={teacher.id} className="hover:bg-slate-50/60">
                      <td className="table-cell font-medium text-slate-900">{teacher.name}</td>
                      <td className="table-cell">{teacher.email}</td>
                      <td className="table-cell"><StatusBadge status={teacher.status} /></td>
                      <td className="table-cell">{formatDate(teacher.createdAt)}</td>
                      <td className="table-cell text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={busyId === teacher.id}
                          onClick={() => setAction({
                            type: 'status',
                            teacher,
                            nextStatus: teacher.status === 'active' ? 'disabled' : 'active',
                          })}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                        >
                          {teacher.status === 'active' ? <ShieldOff size={14} /> : <UserCheck size={14} />}
                          {teacher.status === 'active' ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === teacher.id}
                          onClick={() => setAction({ type: 'revoke', teacher })}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                        >
                          <LogOut size={14} /> Revoke Sessions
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

      {showCreate && (
        <Modal title="Add Teacher" description="The teacher will belong to your institution automatically." onClose={() => setShowCreate(false)}>
          {formError && <div role="alert" className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">{formError}</div>}
          <form onSubmit={createTeacher} className="space-y-4">
            <div>
              <label htmlFor="teacher-name" className="label-field">Full Name</label>
              <input id="teacher-name" className="input-field" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} minLength={2} maxLength={120} required />
            </div>
            <div>
              <label htmlFor="teacher-email" className="label-field">Email</label>
              <input id="teacher-email" type="email" className="input-field" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} required />
            </div>
            <div>
              <label htmlFor="teacher-password" className="label-field">Temporary Password</label>
              <input id="teacher-password" type="password" autoComplete="new-password" className="input-field" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} required />
              <PasswordRules password={form.password} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreate(false)} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={creating} className="btn-primary">
                {creating && <Loader2 size={16} className="animate-spin" />}
                Create Teacher
              </button>
            </div>
          </form>
        </Modal>
      )}

      {action && (
        <ConfirmDialog
          title={action.type === 'status'
            ? `${action.nextStatus === 'active' ? 'Enable' : 'Disable'} ${action.teacher.name}?`
            : `Revoke sessions for ${action.teacher.name}?`}
          message={action.type === 'status'
            ? action.nextStatus === 'active'
              ? 'This teacher will be able to sign in again.'
              : 'This teacher will be signed out and blocked from signing in until re-enabled.'
            : 'All active authentication sessions for this teacher will be invalidated immediately. Their account remains active.'}
          confirmLabel={action.type === 'status' ? (action.nextStatus === 'active' ? 'Enable' : 'Disable') : 'Revoke Sessions'}
          danger={action.type === 'revoke' || action.nextStatus === 'disabled'}
          busy={busyId === action.teacher.id}
          onCancel={() => setAction(null)}
          onConfirm={confirmAction}
        />
      )}
    </div>
  )
}
