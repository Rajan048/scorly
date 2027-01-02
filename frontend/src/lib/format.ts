export interface PasswordRule {
  label: string
  passed: boolean
}

/** Matches backend-node/src/auth/schemas.ts registrationPasswordSchema. */
export function getPasswordRules(password: string): PasswordRule[] {
  const bytes = new TextEncoder().encode(password).length
  return [
    { label: 'At least 12 characters', passed: password.length >= 12 },
    { label: 'At most 72 UTF-8 bytes', passed: bytes <= 72 },
    { label: 'One lowercase letter', passed: /[a-z]/.test(password) },
    { label: 'One uppercase letter', passed: /[A-Z]/.test(password) },
    { label: 'One number', passed: /\d/.test(password) },
    { label: 'One symbol', passed: /[^A-Za-z0-9]/.test(password) },
  ]
}

export function isStrongPassword(password: string): boolean {
  return getPasswordRules(password).every((rule) => rule.passed)
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '—'
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return '—'
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString(undefined, {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

export function formatNumber(value: number | null | undefined, decimals = 0): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '0'
  return value.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
}

export function formatPercent(value: number | null | undefined, decimals = 1): string {
  return `${formatNumber((value ?? 0) * 100, decimals)}%`
}

export function toDateInputValue(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** Convert a local date input value to an ISO timestamp accepted by analytics Zod datetime schema. */
export function dateInputToIso(value: string, endOfDay = false): string | undefined {
  if (!value) return undefined
  const date = new Date(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}`)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

export function getApiErrorDetails(error: any): Record<string, unknown> | null {
  const details = error?.response?.data?.error?.details
  return details && typeof details === 'object' ? details : null
}

export function titleCase(value: string | null | undefined): string {
  if (!value) return '—'
  return value.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase())
}
