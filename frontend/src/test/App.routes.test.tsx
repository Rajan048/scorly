import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import App from '../App'
import { ToastProvider } from '../context/ToastContext'
import type { User, UserRole } from '../lib/types'

const helpers = vi.hoisted(() => ({
  page: (label: string) => ({ default: () => `PAGE:${label}` }),
}))

const auth = vi.hoisted(() => ({
  user: null as User | null,
  loading: false,
}))

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: auth.user,
    loading: auth.loading,
    logout: vi.fn(),
    clearSession: vi.fn(),
  }),
}))

vi.mock('../pages/Login', () => helpers.page('login'))
vi.mock('../pages/ForgotPassword', () => helpers.page('forgot'))
vi.mock('../pages/VerifyOtp', () => helpers.page('verify-otp'))
vi.mock('../pages/ResetPassword', () => helpers.page('reset'))
vi.mock('../pages/ChangePassword', () => helpers.page('change-password'))
vi.mock('../pages/Profile', () => helpers.page('profile'))
vi.mock('../pages/admin/AdminDashboard', () => helpers.page('admin-dashboard'))
vi.mock('../pages/admin/Teachers', () => helpers.page('admin-teachers'))
vi.mock('../pages/admin/AdminAnalytics', () => helpers.page('admin-analytics'))
vi.mock('../pages/admin/AdminSettings', () => helpers.page('admin-settings'))
vi.mock('../pages/platform/PlatformDashboard', () => helpers.page('platform-dashboard'))
vi.mock('../pages/platform/Institutions', () => helpers.page('platform-institutions'))
vi.mock('../pages/platform/Users', () => helpers.page('platform-users'))
vi.mock('../pages/platform/PlatformAnalytics', () => helpers.page('platform-analytics'))
vi.mock('../pages/platform/PlatformSettings', () => helpers.page('platform-settings'))
vi.mock('../pages/teacher/TeacherDashboard', () => helpers.page('teacher-dashboard'))
vi.mock('../pages/teacher/Subjects', () => helpers.page('teacher-subjects'))
vi.mock('../pages/teacher/Exams', () => helpers.page('teacher-exams'))
vi.mock('../pages/teacher/QuestionPapers', () => helpers.page('question-papers'))
vi.mock('../pages/teacher/QuestionPaperDetail', () => helpers.page('question-paper-detail'))
vi.mock('../pages/teacher/AnswerSheets', () => helpers.page('answer-sheets'))
vi.mock('../pages/teacher/Results', () => helpers.page('results'))
vi.mock('../pages/teacher/Analytics', () => helpers.page('teacher-analytics'))
vi.mock('../components/academic/SubjectManager', () => helpers.page('subjects-manager'))
vi.mock('../components/academic/ExamManager', () => helpers.page('exams-manager'))
vi.mock('../pages/landing/HomePage', () => helpers.page('home'))
vi.mock('../pages/landing/FeaturesPage', () => helpers.page('features'))
vi.mock('../pages/landing/HowItWorksPage', () => helpers.page('how-it-works'))
vi.mock('../pages/landing/AboutPage', () => helpers.page('about'))
vi.mock('../pages/landing/ContactPage', () => helpers.page('contact'))

function setUser(role: UserRole | null) {
  auth.user = role ? {
    id: '507f1f77bcf86cd799439011',
    name: 'Test User',
    email: 'test@example.com',
    role,
    institutionId: role === 'platform_super_admin' ? null : '507f1f77bcf86cd799439012',
  } : null
}

function renderAt(path: string) {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </ToastProvider>,
  )
}

describe('role-aware route guards', () => {
  it('redirects unauthenticated users to login', () => {
    setUser(null)
    renderAt('/admin/teachers')
    expect(screen.getByText('PAGE:login')).toBeInTheDocument()
  })

  it('keeps platform super admin out of institution admin routes', () => {
    setUser('platform_super_admin')
    renderAt('/admin/teachers')
    expect(screen.getByText('PAGE:platform-dashboard')).toBeInTheDocument()
    expect(screen.queryByText('PAGE:admin-teachers')).not.toBeInTheDocument()
  })

  it('keeps institution admin and teacher out of platform routes', () => {
    setUser('institution_admin')
    const { unmount } = renderAt('/platform/users')
    expect(screen.getByText('PAGE:admin-dashboard')).toBeInTheDocument()
    unmount()

    setUser('teacher')
    renderAt('/platform/institutions')
    expect(screen.getByText('PAGE:teacher-dashboard')).toBeInTheDocument()
  })

  it('allows each role to reach its own pages', () => {
    setUser('teacher')
    const t = renderAt('/teacher/analytics')
    expect(screen.getByText('PAGE:teacher-analytics')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Subjects/ })).toHaveAttribute('href', '/teacher/subjects')
    t.unmount()

    setUser('institution_admin')
    const a = renderAt('/admin/question-papers')
    expect(screen.getByText('PAGE:question-papers')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Teachers/ })).toHaveAttribute('href', '/admin/teachers')
    a.unmount()

    setUser('platform_super_admin')
    renderAt('/platform/users')
    expect(screen.getByText('PAGE:platform-users')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Institutions/ })).toHaveAttribute('href', '/platform/institutions')
  })

  it('mounts shared account pages for any authenticated role', () => {
    setUser('teacher')
    const t = renderAt('/change-password')
    expect(screen.getByText('PAGE:change-password')).toBeInTheDocument()
    t.unmount()

    setUser('platform_super_admin')
    renderAt('/profile')
    expect(screen.getByText('PAGE:profile')).toBeInTheDocument()
  })
})
