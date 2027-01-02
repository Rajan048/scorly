import { useEffect, type ReactNode } from 'react'
import { AlertCircle, ChevronLeft, ChevronRight, Loader2, Search, X } from 'lucide-react'
import { getPasswordRules } from '../lib/format'
import type { PaginationMeta } from '../lib/types'

export function PageHeader({ title, description, actions }: {
  title: string
  description?: string
  actions?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">{title}</h1>
        {description && <p className="text-sm text-slate-500 mt-1">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function StatCard({ label, value, hint, icon }: {
  label: string
  value: string | number
  hint?: string
  icon?: ReactNode
}) {
  return (
    <div className="card flex items-start gap-3.5">
      {icon && (
        <div className="p-2.5 rounded-lg bg-primary-50 text-primary-600 shrink-0">{icon}</div>
      )}
      <div className="min-w-0">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
        <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{value}</p>
        {hint && <p className="text-xs text-slate-500 mt-0.5">{hint}</p>}
      </div>
    </div>
  )
}

const STATUS_STYLES: Record<string, string> = {
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  succeeded: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  published: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  processed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  draft: 'bg-slate-100 text-slate-700 border-slate-200',
  uploaded: 'bg-sky-50 text-sky-700 border-sky-200',
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  processing: 'bg-blue-50 text-blue-700 border-blue-200',
  disabled: 'bg-rose-50 text-rose-700 border-rose-200',
  suspended: 'bg-rose-50 text-rose-700 border-rose-200',
  failed: 'bg-rose-50 text-rose-700 border-rose-200',
  cancelled: 'bg-slate-100 text-slate-500 border-slate-200',
}

export function StatusBadge({ status }: { status: string }) {
  const style = STATUS_STYLES[status.toLowerCase()] ?? 'bg-slate-100 text-slate-700 border-slate-200'
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${style}`}>
      {status.replace(/_/g, ' ')}
    </span>
  )
}

export function LoadingBlock({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16 text-slate-500" role="status" aria-live="polite">
      <Loader2 size={28} className="animate-spin text-primary-600" />
      <span className="text-sm">{label}</span>
    </div>
  )
}

export function EmptyState({ title, description, action, icon }: {
  title: string
  description?: string
  action?: ReactNode
  icon?: ReactNode
}) {
  return (
    <div className="card text-center py-12">
      {icon && <div className="mx-auto mb-3 text-slate-300 flex justify-center">{icon}</div>}
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      {description && <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">{description}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="card border-rose-200 bg-rose-50/50 text-center py-10" role="alert">
      <AlertCircle className="mx-auto text-rose-500 mb-2" size={28} />
      <h3 className="text-sm font-semibold text-rose-900">Unable to load data</h3>
      <p className="text-sm text-rose-700 mt-1 max-w-md mx-auto">{message}</p>
      {onRetry && <button type="button" onClick={onRetry} className="btn-secondary mt-4">Try again</button>}
    </div>
  )
}

export function Modal({ title, description, onClose, children, wide = false }: {
  title: string
  description?: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 bg-slate-900/40 flex items-center justify-center z-50 p-4 overflow-y-auto"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`card w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} max-h-[90vh] overflow-y-auto shadow-xl`}
      >
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">{title}</h2>
            {description && <p className="text-sm text-slate-500 mt-1">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function ConfirmDialog({ title, message, confirmLabel = 'Confirm', onConfirm, onCancel, busy = false, danger = false }: {
  title: string
  message: string
  confirmLabel?: string
  onConfirm: () => void
  onCancel: () => void
  busy?: boolean
  danger?: boolean
}) {
  return (
    <Modal title={title} onClose={onCancel}>
      <p className="text-sm text-slate-600">{message}</p>
      <div className="flex justify-end gap-2 mt-6">
        <button type="button" onClick={onCancel} disabled={busy} className="btn-secondary">Cancel</button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className={danger ? 'btn-primary bg-rose-600 hover:bg-rose-700 focus:ring-rose-500' : 'btn-primary'}
        >
          {busy && <Loader2 size={16} className="animate-spin" />}
          {confirmLabel}
        </button>
      </div>
    </Modal>
  )
}

export function Pagination({ pagination, onChange }: {
  pagination: PaginationMeta
  onChange: (page: number) => void
}) {
  if (pagination.totalPages <= 1) return null
  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-slate-100 mt-4">
      <p className="text-xs text-slate-500">
        Showing page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="btn-secondary px-3 py-1.5"
          disabled={pagination.page <= 1}
          onClick={() => onChange(pagination.page - 1)}
          aria-label="Previous page"
        >
          <ChevronLeft size={16} /> Previous
        </button>
        <button
          type="button"
          className="btn-secondary px-3 py-1.5"
          disabled={pagination.page >= pagination.totalPages}
          onClick={() => onChange(pagination.page + 1)}
          aria-label="Next page"
        >
          Next <ChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}

export function SearchInput({ value, onChange, placeholder = 'Search…' }: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
}) {
  return (
    <div className="relative w-full sm:max-w-xs">
      <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
      <input
        type="search"
        className="input-field pl-9"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
    </div>
  )
}

export function PasswordRules({ password }: { password: string }) {
  const rules = getPasswordRules(password)
  return (
    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mt-2" aria-label="Password requirements">
      {rules.map((rule) => (
        <li
          key={rule.label}
          className={`text-xs flex items-center gap-1.5 ${rule.passed ? 'text-emerald-700' : 'text-slate-500'}`}
        >
          <span aria-hidden="true">{rule.passed ? '✓' : '○'}</span>
          {rule.label}
        </li>
      ))}
    </ul>
  )
}

export interface BarDatum {
  label: string
  value: number
  sublabel?: string
}

export function BarChart({ title, data, unit = '' }: { title: string; data: BarDatum[]; unit?: string }) {
  const max = Math.max(1, ...data.map((item) => item.value))
  return (
    <div className="card">
      <h3 className="font-display text-sm font-semibold text-slate-900 mb-4">{title}</h3>
      {data.length === 0 ? (
        <p className="text-sm text-slate-500 py-6 text-center">No data for the selected period.</p>
      ) : (
        <div className="space-y-3">
          {data.map((item) => (
            <div key={item.label}>
              <div className="flex justify-between text-xs text-slate-600 mb-1">
                <span className="truncate pr-2 font-medium" title={item.label}>{item.label}</span>
                <span className="tabular-nums font-semibold text-slate-900 shrink-0">
                  {item.value}{unit}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-primary-600 transition-all"
                  style={{ width: `${Math.round((item.value / max) * 100)}%` }}
                />
              </div>
              {item.sublabel && <p className="text-[11px] text-slate-400 mt-0.5">{item.sublabel}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
