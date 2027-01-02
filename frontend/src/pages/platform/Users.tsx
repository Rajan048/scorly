import { useCallback, useEffect, useState } from 'react'
import { api, getApiData, getApiErrorMessage } from '../../services/api'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { formatDate, titleCase } from '../../lib/format'
import type { Institution, PaginationMeta, UserManagementView } from '../../lib/types'
import {
  ConfirmDialog, EmptyState, ErrorState, LoadingBlock, PageHeader,
  Pagination, SearchInput, StatusBadge,
} from '../../components/ui'
import { LogOut, ShieldOff, UserCheck, Users as UsersIcon } from 'lucide-react'

const PAGE_SIZE = 20

export default function Users() {
  const { user } = useAuth()
  const { showSuccess, showError } = useToast()
  const [users, setUsers] = useState<UserManagementView[]>([])
  const [institutions, setInstitutions] = useState<Institution[]>([])
  const [pagination, setPagination] = useState<PaginationMeta | null>(null)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [institutionId, setInstitutionId] = useState('')
  const [role, setRole] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [action, setAction] = useState<{
    type: 'status' | 'revoke'
    user: UserManagementView
    nextStatus?: 'active' | 'disabled'
  } | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(searchInput.trim()); setPage(1) }, 300)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  useEffect(() => {
    api.get('/api/platform/institutions', { params: { page: 1, pageSize: 100 } })
      .then((response) => setInstitutions(getApiData<{ institutions: Institution[] }>(response).institutions ?? []))
      .catch(() => setInstitutions([]))
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await api.get('/api/platform/users', {
        params: {
          page,
          pageSize: PAGE_SIZE,
          ...(search ? { search } : {}),
          ...(institutionId ? { institutionId } : {}),
          ...(role ? { role } : {}),
          ...(status ? { status } : {}),
        },
      })
      const payload = getApiData<{ users: UserManagementView[]; pagination: PaginationMeta }>(response)
      setUsers(payload.users ?? [])
      setPagination(payload.pagination)
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Failed to load platform users.')
      setError(msg)
      showError(msg)
    } finally {
      setLoading(false)
    }
  }, [page, search, institutionId, role, status, showError])

  useEffect(() => { load() }, [load])

  const confirmAction = async () => {
    if (!action) return
    setBusyId(action.user.id)
    try {
      if (action.type === 'status' && action.nextStatus) {
        await api.patch(`/api/platform/users/${action.user.id}/status`, { status: action.nextStatus })
        showSuccess(`User ${action.nextStatus === 'active' ? 'activated' : 'deactivated'}.`)
      } else {
        await api.post(`/api/platform/users/${action.user.id}/revoke-sessions`)
        showSuccess('All active sessions for this user were revoked.')
      }
      setAction(null)
      await load()
    } catch (err: any) {
      showError(getApiErrorMessage(err, 'Action failed.'))
    } finally {
      setBusyId(null)
    }
  }

  const institutionName = (id: string | null) =>
    id ? institutions.find((item) => item.id === id)?.name ?? id : 'Platform'

  return (
    <div className="space-y-6">
      <PageHeader title="Platform Users" description="Review accounts across all institutions and manage access" />

      <div className="card">
        <div className="flex flex-col gap-3 mb-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <SearchInput value={searchInput} onChange={setSearchInput} placeholder="Search name or email…" />
            {pagination && <span className="text-xs text-slate-500">{pagination.total} user(s)</span>}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              className="input-field"
              value={institutionId}
              onChange={(event) => { setInstitutionId(event.target.value); setPage(1) }}
              aria-label="Filter by institution"
            >
              <option value="">All institutions</option>
              {institutions.map((inst) => <option key={inst.id} value={inst.id}>{inst.name}</option>)}
            </select>
            <select
              className="input-field"
              value={role}
              onChange={(event) => { setRole(event.target.value); setPage(1) }}
              aria-label="Filter by role"
            >
              <option value="">All roles</option>
              <option value="platform_super_admin">Platform Super Admin</option>
              <option value="institution_admin">Institution Admin</option>
              <option value="teacher">Teacher</option>
            </select>
            <select
              className="input-field"
              value={status}
              onChange={(event) => { setStatus(event.target.value); setPage(1) }}
              aria-label="Filter by status"
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
            </select>
          </div>
        </div>

        {loading ? <LoadingBlock label="Loading users…" /> : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : users.length === 0 ? (
          <EmptyState icon={<UsersIcon size={36} />} title="No matching users" description="Adjust your filters to see other accounts." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="border-b border-slate-200">
                  <tr>
                    <th className="table-header">Name</th>
                    <th className="table-header">Email</th>
                    <th className="table-header">Role</th>
                    <th className="table-header">Institution</th>
                    <th className="table-header">Status</th>
                    <th className="table-header">Created</th>
                    <th className="table-header text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/60">
                      <td className="table-cell font-medium text-slate-900">{item.name}</td>
                      <td className="table-cell">{item.email}</td>
                      <td className="table-cell">{titleCase(item.role)}</td>
                      <td className="table-cell">{institutionName(item.institutionId)}</td>
                      <td className="table-cell"><StatusBadge status={item.status} /></td>
                      <td className="table-cell">{formatDate(item.createdAt)}</td>
                      <td className="table-cell text-right whitespace-nowrap">
                        {item.id === user?.id ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-primary-600">
                            <UserCheck size={14} /> Current account
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => setAction({
                                type: 'status',
                                user: item,
                                nextStatus: item.status === 'active' ? 'disabled' : 'active',
                              })}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                            >
                              {item.status === 'active' ? <ShieldOff size={14} /> : <UserCheck size={14} />}
                              {item.status === 'active' ? 'Deactivate' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => setAction({ type: 'revoke', user: item })}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                            >
                              <LogOut size={14} /> Revoke Sessions
                            </button>
                          </>
                        )}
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

      {action && (
        <ConfirmDialog
          title={action.type === 'status'
            ? `${action.nextStatus === 'active' ? 'Activate' : 'Deactivate'} ${action.user.name}?`
            : `Revoke sessions for ${action.user.name}?`}
          message={action.type === 'status'
            ? action.nextStatus === 'active'
              ? 'This user will be able to sign in again.'
              : 'This user will be signed out and blocked from signing in until re-activated.'
            : 'All active authentication sessions for this user will be invalidated immediately.'}
          confirmLabel={action.type === 'status' ? (action.nextStatus === 'active' ? 'Activate' : 'Deactivate') : 'Revoke Sessions'}
          danger={action.type === 'revoke' || action.nextStatus === 'disabled'}
          busy={busyId === action.user.id}
          onCancel={() => setAction(null)}
          onConfirm={confirmAction}
        />
      )}
    </div>
  )
}
