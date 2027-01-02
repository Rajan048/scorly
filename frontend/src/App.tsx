import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './context/AuthContext'
import type { UserRole } from './lib/types'
import Login from './pages/Login'
import ForgotPassword from './pages/ForgotPassword'
import VerifyOtp from './pages/VerifyOtp'
import ResetPassword from './pages/ResetPassword'
import ChangePassword from './pages/ChangePassword'
import Profile from './pages/Profile'
import Layout from './components/Layout'

import AdminDashboard from './pages/admin/AdminDashboard'
import AdminTeachers from './pages/admin/Teachers'
import AdminAnalytics from './pages/admin/AdminAnalytics'
import AdminSettings from './pages/admin/AdminSettings'

import PlatformDashboard from './pages/platform/PlatformDashboard'
import PlatformInstitutions from './pages/platform/Institutions'
import PlatformUsers from './pages/platform/Users'
import PlatformAnalytics from './pages/platform/PlatformAnalytics'
import PlatformSettings from './pages/platform/PlatformSettings'

import TeacherDashboard from './pages/teacher/TeacherDashboard'
import TeacherSubjects from './pages/teacher/Subjects'
import TeacherExams from './pages/teacher/Exams'
import TeacherQuestionPapers from './pages/teacher/QuestionPapers'
import QuestionPaperDetail from './pages/teacher/QuestionPaperDetail'
import TeacherAnswerSheets from './pages/teacher/AnswerSheets'
import TeacherResults from './pages/teacher/Results'
import TeacherAnalytics from './pages/teacher/Analytics'

import SubjectManager from './components/academic/SubjectManager'
import ExamManager from './components/academic/ExamManager'

// Landing Pages
import HomePage from './pages/landing/HomePage'
import FeaturesPage from './pages/landing/FeaturesPage'
import HowItWorksPage from './pages/landing/HowItWorksPage'
import AboutPage from './pages/landing/AboutPage'
import ContactPage from './pages/landing/ContactPage'

const ALL_ROLES: UserRole[] = ['teacher', 'institution_admin', 'platform_super_admin']

export function homePath(role: UserRole | undefined): string {
  if (role === 'platform_super_admin') return '/platform'
  if (role === 'institution_admin') return '/admin'
  return '/teacher'
}

function ProtectedRoute({ children, allowedRoles }: { children: React.ReactNode; allowedRoles: UserRole[] }) {
  const { user, loading } = useAuth()

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-primary-500" />
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/login" replace />
  }

  if (!allowedRoles.includes(user.role)) {
    return <Navigate to={homePath(user.role)} replace />
  }

  return <>{children}</>
}

export default function App() {
  return (
    <Routes>
      {/* ── Landing Pages (public) ── */}
      <Route path="/" element={<HomePage />} />
      <Route path="/features" element={<FeaturesPage />} />
      <Route path="/how-it-works" element={<HowItWorksPage />} />
      <Route path="/about" element={<AboutPage />} />
      <Route path="/contact" element={<ContactPage />} />

      {/* ── Auth Pages ── */}
      <Route path="/login" element={<Login />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/verify-otp" element={<VerifyOtp />} />
      <Route path="/reset-password" element={<ResetPassword />} />

      {/* ── Institution Admin (protected) ── */}
      <Route
        path="/admin/*"
        element={
          <ProtectedRoute allowedRoles={['institution_admin']}>
            <Layout>
              <Routes>
                <Route index element={<AdminDashboard />} />
                <Route path="teachers" element={<AdminTeachers />} />
                <Route path="subjects" element={<SubjectManager canManage />} />
                <Route path="exams" element={<ExamManager />} />
                <Route path="question-papers" element={<TeacherQuestionPapers />} />
                <Route path="question-papers/:id" element={<QuestionPaperDetail />} />
                <Route path="answer-sheets" element={<TeacherAnswerSheets />} />
                <Route path="results" element={<TeacherResults />} />
                <Route path="analytics" element={<AdminAnalytics />} />
                <Route path="settings" element={<AdminSettings />} />
                <Route path="*" element={<Navigate to="/admin" replace />} />
              </Routes>
            </Layout>
          </ProtectedRoute>
        }
      />

      {/* ── Platform Super Admin (protected) ── */}
      <Route
        path="/platform/*"
        element={
          <ProtectedRoute allowedRoles={['platform_super_admin']}>
            <Layout>
              <Routes>
                <Route index element={<PlatformDashboard />} />
                <Route path="institutions" element={<PlatformInstitutions />} />
                <Route path="users" element={<PlatformUsers />} />
                <Route path="analytics" element={<PlatformAnalytics />} />
                <Route path="settings" element={<PlatformSettings />} />
                <Route path="*" element={<Navigate to="/platform" replace />} />
              </Routes>
            </Layout>
          </ProtectedRoute>
        }
      />

      {/* ── Teacher (protected) ── */}
      <Route
        path="/teacher/*"
        element={
          <ProtectedRoute allowedRoles={['teacher']}>
            <Layout>
              <Routes>
                <Route index element={<TeacherDashboard />} />
                <Route path="subjects" element={<TeacherSubjects />} />
                <Route path="exams" element={<TeacherExams />} />
                <Route path="question-papers" element={<TeacherQuestionPapers />} />
                <Route path="question-papers/:id" element={<QuestionPaperDetail />} />
                <Route path="answer-sheets" element={<TeacherAnswerSheets />} />
                <Route path="results" element={<TeacherResults />} />
                <Route path="analytics" element={<TeacherAnalytics />} />
                <Route path="*" element={<Navigate to="/teacher" replace />} />
              </Routes>
            </Layout>
          </ProtectedRoute>
        }
      />

      {/* ── Shared Account Pages (any authenticated role) ── */}
      <Route
        path="/profile"
        element={
          <ProtectedRoute allowedRoles={ALL_ROLES}>
            <Layout><Profile /></Layout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/change-password"
        element={
          <ProtectedRoute allowedRoles={ALL_ROLES}>
            <Layout><ChangePassword /></Layout>
          </ProtectedRoute>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
