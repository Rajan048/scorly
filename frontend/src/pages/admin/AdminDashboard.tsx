import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, getApiData, getApiErrorMessage } from '../../services/api'
import { useToast } from '../../context/ToastContext'
import { formatDate, formatNumber, formatPercent } from '../../lib/format'
import type { AnalyticsSummary, AnswerSheet, PaginationMeta } from '../../lib/types'
import {
  BarChart3, BookOpen, CheckCircle2, ClipboardList, FileText, Users,
} from 'lucide-react'
import { EmptyState, ErrorState, LoadingBlock, PageHeader, StatCard, StatusBadge } from '../../components/ui'

export default function AdminDashboard() {
  const { showError } = useToast()
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null)
  const [teacherCount, setTeacherCount] = useState<number | null>(null)
  const [recentSheets, setRecentSheets] = useState<AnswerSheet[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [summaryRes, teachersRes, sheetsRes] = await Promise.all([
        api.get('/api/analytics/institution/summary'),
        api.get('/api/institution/teachers', { params: { page: 1, pageSize: 1 } }),
        api.get('/api/answer-sheets'),
      ])
      setSummary(getApiData<{ summary: AnalyticsSummary }>(summaryRes).summary)
      const teacherPayload = getApiData<{ pagination: PaginationMeta }>(teachersRes)
      setTeacherCount(teacherPayload.pagination.total)
      setRecentSheets((getApiData<{ answerSheets: AnswerSheet[] }>(sheetsRes).answerSheets ?? []).slice(0, 8))
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Failed to load dashboard data.')
      setError(msg)
      showError(msg)
    } finally {
      setLoading(false)
    }
  }, [showError])

  useEffect(() => { load() }, [load])

  return (
    <div className="space-y-6">
      <PageHeader
        title="Institution Dashboard"
        description="Overview of teachers, academic activity, and evaluation processing for your institution"
      />

      {error ? <ErrorState message={error} onRetry={load} /> : loading ? (
        <LoadingBlock label="Loading dashboard…" />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <StatCard label="Teachers" value={teacherCount ?? 0} icon={<Users size={20} />} />
            <StatCard label="Subjects" value={summary?.academic.subjectCount ?? 0} hint={`${summary?.academic.exams.total ?? 0} exams`} icon={<BookOpen size={20} />} />
            <StatCard label="Question Papers" value={summary?.academic.questionPapers.total ?? 0} hint={`${summary?.academic.questionCount ?? 0} questions`} icon={<FileText size={20} />} />
            <StatCard label="Answer Sheets" value={summary?.answerSheetProcessing.total ?? 0} hint={`${summary?.answerSheetProcessing.succeeded ?? 0} processed`} icon={<ClipboardList size={20} />} />
            <StatCard label="Avg Marks" value={formatNumber(summary?.marks.averageMarksObtained ?? 0, 2)} hint={formatPercent(summary?.marks.averagePercentage ?? 0)} icon={<BarChart3 size={20} />} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard label="Successful Evaluations" value={summary?.evaluations.succeeded ?? 0} icon={<CheckCircle2 size={20} />} />
            <StatCard label="Pending / Processing" value={(summary?.evaluations.pending ?? 0) + (summary?.evaluations.processing ?? 0)} />
            <StatCard label="Failed Evaluations" value={summary?.evaluations.failed ?? 0} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Link to="/admin/teachers" className="card hover:border-primary-300 transition-colors block">
              <Users size={20} className="text-primary-600 mb-2" />
              <h2 className="font-display text-sm font-semibold text-slate-900">Manage Teachers</h2>
              <p className="text-xs text-slate-500 mt-1">Create accounts, disable access, and revoke active sessions.</p>
            </Link>
            <Link to="/admin/question-papers" className="card hover:border-primary-300 transition-colors block">
              <FileText size={20} className="text-primary-600 mb-2" />
              <h2 className="font-display text-sm font-semibold text-slate-900">Question Papers</h2>
              <p className="text-xs text-slate-500 mt-1">Import PDFs, review extracted questions and marks.</p>
            </Link>
            <Link to="/admin/analytics" className="card hover:border-primary-300 transition-colors block">
              <BarChart3 size={20} className="text-primary-600 mb-2" />
              <h2 className="font-display text-sm font-semibold text-slate-900">Analytics</h2>
              <p className="text-xs text-slate-500 mt-1">Filter real processing, evaluation, and marks statistics.</p>
            </Link>
          </div>

          <div className="card">
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 className="font-display text-base font-semibold text-slate-900">Recent Answer Sheets</h2>
              <Link to="/admin/answer-sheets" className="text-sm font-medium text-primary-600 hover:text-primary-700">
                View all →
              </Link>
            </div>
            {recentSheets.length === 0 ? (
              <EmptyState
                icon={<ClipboardList size={34} />}
                title="No answer sheets uploaded"
                description="Uploaded answer sheets and their processing status will appear here."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="border-b border-slate-200">
                    <tr>
                      <th className="table-header">Student</th>
                      <th className="table-header">Uploaded</th>
                      <th className="table-header">Status</th>
                      <th className="table-header">Error</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {recentSheets.map((sheet) => (
                      <tr key={sheet.id} className="hover:bg-slate-50/60">
                        <td className="table-cell font-medium text-slate-900">{sheet.studentName}</td>
                        <td className="table-cell">{formatDate(sheet.createdAt)}</td>
                        <td className="table-cell"><StatusBadge status={sheet.submissionStatus} /></td>
                        <td className="table-cell text-slate-500 max-w-xs truncate" title={sheet.processingError ?? undefined}>
                          {sheet.processingError ?? '—'}
                        </td>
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
