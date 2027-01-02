import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { KeyRound, ShieldCheck } from 'lucide-react'
import { PageHeader } from '../../components/ui'
import { titleCase } from '../../lib/format'

export default function PlatformSettings() {
  const { user } = useAuth()
  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform Settings"
        description="Super-admin account and security"
        actions={
          <Link to="/change-password" className="btn-secondary">
            <KeyRound size={16} /> Change Password
          </Link>
        }
      />
      <div className="card max-w-2xl space-y-4">
        <div className="flex items-center gap-2 text-primary-600">
          <ShieldCheck size={20} />
          <h2 className="font-display text-base font-semibold text-slate-900">Administrator Account</h2>
        </div>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <dt className="text-xs uppercase tracking-wide text-slate-500">Name</dt>
            <dd className="text-sm text-slate-900 mt-1">{user?.name ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-slate-500">Email</dt>
            <dd className="text-sm text-slate-900 mt-1">{user?.email ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-slate-500">Role</dt>
            <dd className="text-sm text-slate-900 mt-1">{titleCase(user?.role)}</dd>
          </div>
        </dl>
        <p className="text-xs text-slate-500 border-t border-slate-100 pt-4">
          Institution provisioning, user status changes, and session revocation are managed from the Institutions and Users pages.
        </p>
      </div>
    </div>
  )
}
