import { ReactNode, useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { LogOut, LayoutDashboard, FileText, ClipboardList, BarChart3, Menu, X } from 'lucide-react'

interface LayoutProps {
  children: ReactNode
}

export default function Layout({ children }: LayoutProps) {
  const { user, logout } = useAuth()
  const { showSuccess } = useToast()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)

  const handleLogout = () => {
    logout()
    showSuccess('Logged out successfully.')
    navigate('/login')
  }

  const isAdmin = user?.role === 'institution_admin' || user?.role === 'platform_super_admin'

  const getLinkClass = (path: string) => {
    const baseClass = "flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-medium transition-all"
    const [pathName, pathSearch] = path.split('?')
    const isActive = pathSearch
      ? location.pathname === pathName && location.search.includes(pathSearch)
      : location.pathname === pathName && (!location.search || location.search === '?tab=overview')
    return isActive
      ? `${baseClass} bg-primary-50 text-primary-600 shadow-sm border border-primary-100/50`
      : `${baseClass} text-slate-600 hover:bg-slate-100 hover:text-slate-900`
  }

  const toggleMobileMenu = () => setMobileOpen(!mobileOpen)

  return (
    <div className="min-h-screen flex bg-slate-50 overflow-x-hidden">
      {/* Mobile overlay */}
      <div
        className={`fixed inset-0 bg-black bg-opacity-50 z-40 transition-opacity duration-300 ${mobileOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        onClick={toggleMobileMenu}
      />

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 w-64 bg-white border-r border-slate-200 flex flex-col shadow-sm z-30 transform transition-transform duration-300 ${mobileOpen ? 'translate-x-0' : '-translate-x-full'} md:translate-x-0 md:static`}
      >
        <div className="p-6 border-b border-slate-100 shrink-0">
          <Link
            to={isAdmin ? '/admin' : '/teacher'}
            className="flex items-center gap-2.5 group"
            title="Go to dashboard"
          >
            <img
              src="/logo.jpg"
              alt="Scorely Logo"
              className="w-8 h-8 rounded-lg object-cover shadow-sm group-hover:scale-105 transition-transform"
            />
            <div>
              <h1 className="font-display font-bold text-slate-900 leading-none group-hover:text-primary-600 transition-colors">
                Scorely
              </h1>
              <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-400 mt-1 block">
                {user?.role} Portal
              </span>
            </div>
          </Link>
        </div>
        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          {isAdmin ? (
            <>
              <Link to="/admin" className={getLinkClass('/admin')}>
                <LayoutDashboard size={18} /> Dashboard
              </Link>
              <Link to="/admin?tab=teachers" className={getLinkClass('/admin?tab=teachers')}>
                <ClipboardList size={18} /> Teachers
              </Link>
              <Link to="/admin?tab=reports" className={getLinkClass('/admin?tab=reports')}>
                <BarChart3 size={18} /> Reports
              </Link>
            </>
          ) : (
            <>
              <Link to="/teacher" className={getLinkClass('/teacher')}>
                <LayoutDashboard size={18} /> Dashboard
              </Link>
              <Link to="/teacher/question-papers" className={getLinkClass('/teacher/question-papers')}>
                <FileText size={18} /> Question Papers
              </Link>
              <Link to="/teacher/answer-sheets" className={getLinkClass('/teacher/answer-sheets')}>
                <ClipboardList size={18} /> Answer Sheets
              </Link>
              <Link to="/teacher/results" className={getLinkClass('/teacher/results')}>
                <BarChart3 size={18} /> Results
              </Link>
            </>
          )}
        </nav>
        <div className="p-4 border-t border-slate-100 shrink-0">
          <button
            onClick={handleLogout}
            className="flex items-center gap-3 px-4 py-2.5 w-full rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600 text-sm font-medium transition"
          >
            <LogOut size={18} /> Logout
          </button>
        </div>
      </aside>

      {/* Main content with mobile header */}
      <main className="flex-1 ml-0 md:ml-64 min-w-0">
        {/* Mobile top bar */}
        <header className="flex items-center justify-between p-4 md:hidden border-b border-slate-200 bg-white">
          <button onClick={toggleMobileMenu} className="p-2 rounded-md hover:bg-slate-100" aria-label="Toggle menu">
            {mobileOpen ? <X size={24} /> : <Menu size={24} />}
          </button>
          <Link
            to={isAdmin ? '/admin' : '/teacher'}
            className="flex items-center gap-2 group"
            title="Go to dashboard"
          >
            <img src="/logo.jpg" alt="Scorely Logo" className="w-7 h-7 rounded-md object-cover" />
            <span className="font-display font-bold text-slate-900 group-hover:text-primary-600 transition-colors">
              Scorely
            </span>
          </Link>
          <span className="text-xs font-semibold px-2 py-1 rounded bg-slate-100 text-slate-600">
            {user?.role?.toUpperCase()}
          </span>
        </header>
        <div className="p-8 max-w-7xl mx-auto">{children}</div>
      </main>
    </div>
  )
}
