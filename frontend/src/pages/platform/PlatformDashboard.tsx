import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, getApiData, getApiErrorMessage } from '../../services/api'
import { useToast } from '../../context/ToastContext'
import { formatDate } from '../../lib/format'
import type { Institution, PaginationMeta } from '../../lib/types'
import { BarChart3, Building2, ShieldCheck, Users } from 'lucide-react'
import { EmptyState, ErrorState, LoadingBlock, PageHeader, StatCard, StatusBadge } from '../../components/ui'

export default function PlatformDashboard() {
  const { showError } = useToast()
  const [institutions, setInstitutions] = useState<Institution[]>([])
  const [activeInstitutions, setActiveInstitutions] = useState<number | null>(null)
  const [suspendedInstitutions, setSuspendedInstitutions] = useState<number | null>(null)
  const [totalUsers, setTotalUsers] = useState<number | null>(null)
  const [activeUsers, setActiveUsers] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [instRes, instActiveRes, instSuspendedRes, usersRes, usersActiveRes] = await Promise.all([
        api.get('/api/platform/institutions', { params: { page: 1, pageSize: 8 } }),
        api.get('/api/platform/institutions', { params: { page: 1, pageSize: 1, status: 'active' } }),
        api.get('/api/platform/institutions', { params: { page: 1, pageSize: 1, status: 'suspended' } }),
        api.get('/api/platform/users', { params: { page: 1, pageSize: 1 } }),
        api.get('/api/platform/users', { params: { page: 1, pageSize: 1, status: 'active' } }),
      ])
      const instPayload = getApiData<{ institutions: Institution[]; pagination: PaginationMeta }>(instRes)
      setInstitutions(instPayload.institutions ?? [])
      setActiveInstitutions(getApiData<{ pagination: PaginationMeta }>(instActiveRes).pagination.total)
      setSuspendedInstitutions(getApiData<{ pagination: PaginationMeta }>(instSuspendedRes).pagination.total)
      setTotalUsers(getApiData<{ pagination: PaginationMeta }>(usersRes).pagination.total)
      setActiveUsers(getApiData<{ pagination: PaginationMeta }>(usersActiveRes).pagination.total)
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Failed to load platform dashboard.')
      setError(msg)
      showError(msg)
    } finally {
      setLoading(false)
    }
  }, [showError])

  useEffect(() => { load() }, [load])

  return (
    <div className="space-y-6">
      <PageHeader title="Platform Dashboard" description="Platform-wide institutions and user accounts" />

      {error ? <ErrorState message={error} onRetry={load} /> : loading ? (
        <LoadingBlock label="Loading platform dashboard…" />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Institutions" value={(activeInstitutions ?? 0) + (suspendedInstitutions ?? 0)} icon={<Building2 size={20} />} />
            <StatCard label="Active Institutions" value={activeInstitutions ?? 0} icon={<ShieldCheck size={20} />} />
            <StatCard label="Suspended" value={suspendedInstitutions ?? 0} />
            <StatCard label="Platform Users" value={totalUsers ?? 0} hint={`${activeUsers ?? 0} active`} icon={<Users size={20} />} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Link to="/platform/institutions" className="card hover:border-primary-300 transition-colors block">
              <Building2 size={20} className="text-primary-600 mb-2" />
              <h2 className="font-display text-sm font-semibold text-slate-900">Institutions</h2>
              <p className="text-xs text-slate-500 mt-1">Provision institutions and manage activation status.</p>
            </Link>
            <Link to="/platform/users" className="card hover:border-primary-300 transition-colors block">
              <Users size={20} className="text-primary-600 mb-2" />
              <h2 className="font-display text-sm font-semibold text-slate-900">Users</h2>
              <p className="text-xs text-slate-500 mt-1">Review accounts, disable access, and revoke sessions.</p>
            </Link>
            <Link to="/platform/analytics" className="card hover:border-primary-300 transition-colors block">
              <BarChart3 size={20} className="text-primary-600 mb-2" />
              <h2 className="font-display text-sm font-semibold text-slate-900">Institution Analytics</h2>
              <p className="text-xs text-slate-500 mt-1">Inspect processing and evaluation metrics for a selected institution.</p>
            </Link>
          </div>

          <div className="card">
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 className="font-display text-base font-semibold text-slate-900">Recent Institutions</h2>
              <Link to="/platform/institutions" className="text-sm font-medium text-primary-600 hover:text-primary-700">
                View all →
              </Link>
            </div>
            {institutions.length === 0 ? (
              <EmptyState icon={<Building2 size={34} />} title="No institutions provisioned" description="Provision your first institution from the Institutions page." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="border-b border-slate-200">
                    <tr>
                      <th className="table-header">Name</th>
                      <th className="table-header">Slug</th>
                      <th className="table-header">Created</th>
                      <th className="table-header">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {institutions.map((inst) => (
                      <tr key={inst.id} className="hover:bg-slate-50/60">
                        <td className="table-cell font-medium text-slate-900">{inst.name}</td>
                        <td className="table-cell font-mono text-xs text-slate-500">{inst.slug}</td>
                        <td className="table-cell">{formatDate(inst.createdAt)}</td>
                        <td className="table-cell"><StatusBadge status={inst.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
