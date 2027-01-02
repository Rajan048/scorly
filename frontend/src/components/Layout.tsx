import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import {
  LogOut, LayoutDashboard, FileText, ClipboardList, BarChart3, Menu, X,
  Users, BookOpen, Building2, Settings, User, KeyRound, CalendarDays,
  type LucideIcon,
} from 'lucide-react'
import { titleCase } from '../lib/format'
import type { UserRole } from '../lib/types'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
}

const NAVIGATION: Record<UserRole, NavItem[]> = {
  teacher: [
    { to: '/teacher', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/teacher/subjects', label: 'Subjects', icon: BookOpen },
    { to: '/teacher/exams', label: 'Exams', icon: CalendarDays },
    { to: '/teacher/question-papers', label: 'Question Papers', icon: FileText },
    { to: '/teacher/answer-sheets', label: 'Answer Sheets', icon: ClipboardList },
    { to: '/teacher/results', label: 'Results', icon: BarChart3 },
    { to: '/teacher/analytics', label: 'Analytics', icon: BarChart3 },
  ],
  institution_admin: [
    { to: '/admin', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/admin/teachers', label: 'Teachers', icon: Users },
    { to: '/admin/subjects', label: 'Subjects', icon: BookOpen },
    { to: '/admin/exams', label: 'Exams', icon: CalendarDays },
    { to: '/admin/question-papers', label: 'Question Papers', icon: FileText },
    { to: '/admin/answer-sheets', label: 'Answer Sheets', icon: ClipboardList },
    { to: '/admin/analytics', label: 'Analytics', icon: BarChart3 },
    { to: '/admin/settings', label: 'Settings', icon: Settings },
  ],
  platform_super_admin: [
    { to: '/platform', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/platform/institutions', label: 'Institutions', icon: Building2 },
    { to: '/platform/users', label: 'Users', icon: Users },
    { to: '/platform/analytics', label: 'Analytics', icon: BarChart3 },
    { to: '/platform/settings', label: 'Settings', icon: Settings },
  ],
}

const ACCOUNT_ITEMS: NavItem[] = [
  { to: '/profile', label: 'Profile', icon: User },
  { to: '/change-password', label: 'Change Password', icon: KeyRound },
]

export default function Layout({ children }: LayoutProps) {
  const { user, logout } = useAuth()
  const { showSuccess } = useToast()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)

  const role: UserRole = user?.role ?? 'teacher'
  const home = role === 'platform_super_admin' ? '/platform' : role === 'institution_admin' ? '/admin' : '/teacher'
  const items = NAVIGATION[role]

  const handleLogout = async () => {
    await logout()
    showSuccess('Logged out successfully.')
    navigate('/login', { replace: true })
  }

  const isActive = (path: string) => path === home
    ? location.pathname === path
    : location.pathname === path || location.pathname.startsWith(`${path}/`)

  const linkClass = (path: string) => `flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
    isActive(path)
      ? 'bg-primary-50 text-primary-700 border border-primary-100'
      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
  }`

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="p-5 border-b border-slate-100 shrink-0">
        <Link to={home} className="flex items-center gap-2.5" onClick={() => setMobileOpen(false)}>
          <img src="/logo.jpg" alt="Scorely Logo" className="w-8 h-8 rounded-lg object-cover" />
          <div>
            <h1 className="font-display font-bold text-slate-900 leading-none">Scorely</h1>
            <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-400 mt-1 block">
              {titleCase(user?.role)} Portal
            </span>
          </div>
        </Link>
      </div>

      <nav className="flex-1 p-3 space-y-6 overflow-y-auto" aria-label="Main navigation">
        <div className="space-y-1">
          {items.map((item) => {
            const Icon = item.icon
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                className={linkClass(item.to)}
              >
                <Icon size={18} className="shrink-0" /> {item.label}
              </Link>
            )
          })}
        </div>

        <div>
          <p className="px-3.5 mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Account</p>
          <div className="space-y-1">
            {ACCOUNT_ITEMS.map((item) => {
              const Icon = item.icon
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileOpen(false)}
                  className={linkClass(item.to)}
                >
                  <Icon size={18} className="shrink-0" /> {item.label}
                </Link>
              )
            })}
          </div>
        </div>
      </nav>

      <div className="p-3 border-t border-slate-100 shrink-0 space-y-2">
        <div className="px-3 py-2 rounded-lg bg-slate-50">
          <p className="text-sm font-semibold text-slate-900 truncate">{user?.name}</p>
          <p className="text-xs text-slate-500 truncate">{user?.email}</p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex items-center gap-3 px-3.5 py-2.5 w-full rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600 text-sm font-medium transition-colors"
        >
          <LogOut size={18} /> Logout
        </button>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen flex bg-slate-50">
      <div
        className={`fixed inset-0 bg-slate-900/40 z-40 md:hidden ${mobileOpen ? 'block' : 'hidden'}`}
        onClick={() => setMobileOpen(false)}
        aria-hidden="true"
      />
      <aside className={`fixed inset-y-0 left-0 w-64 bg-white border-r border-slate-200 z-50 transform transition-transform md:translate-x-0 md:static md:shrink-0 ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        {sidebarContent}
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="flex items-center justify-between p-4 md:hidden border-b border-slate-200 bg-white">
          <button onClick={() => setMobileOpen((value) => !value)} className="p-2 rounded-md text-slate-600 hover:bg-slate-100" aria-label="Toggle menu">
            {mobileOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
          <Link to={home} className="font-display font-bold text-slate-900">Scorely</Link>
          <span className="text-[11px] font-semibold px-2 py-1 rounded bg-slate-100 text-slate-600">
            {titleCase(user?.role)}
          </span>
        </header>
        <main className="flex-1 p-5 sm:p-8 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  )
}

interface LayoutProps {
  children: ReactNode
}
