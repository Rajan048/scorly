import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, getApiData, getApiErrorMessage } from '../../services/api'
import { useToast } from '../../context/ToastContext'
import { formatDate, formatNumber, formatPercent } from '../../lib/format'
import type { AnalyticsSummary, AnswerSheet, EvaluationResult, Exam, Subject } from '../../lib/types'
import {
  BarChart3, BookOpen, CheckCircle2, ClipboardList, FileText, Upload,
} from 'lucide-react'
import { EmptyState, ErrorState, LoadingBlock, PageHeader, StatCard, StatusBadge } from '../../components/ui'

export default function TeacherDashboard() {
  const { showError } = useToast()
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null)
  const [subjects, setSubjects] = useState<Subject[]>([])
  const [exams, setExams] = useState<Exam[]>([])
  const [recentSheets, setRecentSheets] = useState<AnswerSheet[]>([])
  const [results, setResults] = useState<EvaluationResult[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [analyticsRes, subjectsRes, examsRes, sheetsRes, resultsRes] = await Promise.all([
        api.get('/api/analytics/teachers/me'),
        api.get('/api/academic/subjects'),
        api.get('/api/academic/exams'),
        api.get('/api/answer-sheets'),
        api.get('/api/evaluations/results'),
      ])
      setSummary(getApiData<{ summary: AnalyticsSummary }>(analyticsRes).summary)
      setSubjects(getApiData<{ subjects: Subject[] }>(subjectsRes).subjects ?? [])
      setExams(getApiData<{ exams: Exam[] }>(examsRes).exams ?? [])
      setRecentSheets((getApiData<{ answerSheets: AnswerSheet[] }>(sheetsRes).answerSheets ?? []).slice(0, 8))
      setResults(getApiData<{ results: EvaluationResult[] }>(resultsRes).results ?? [])
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Failed to load teacher dashboard.')
      setError(msg)
      showError(msg)
    } finally {
      setLoading(false)
    }
  }, [showError])

  useEffect(() => { load() }, [load])

  return (
    <div className="space-y-6">
      <PageHeader title="Teacher Dashboard" description="Your subjects, exams, evaluations, and recent activity" />

      {error ? <ErrorState message={error} onRetry={load} /> : loading ? (
        <LoadingBlock label="Loading dashboard…" />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Subjects" value={summary?.academic.subjectCount ?? 0} hint={`${subjects.length} available`} icon={<BookOpen size={20} />} />
            <StatCard label="Question Papers" value={summary?.academic.questionPapers.total ?? 0} hint={`${summary?.academic.questionCount ?? 0} questions`} icon={<FileText size={20} />} />
            <StatCard label="Evaluated Sheets" value={summary?.answerSheetProcessing.succeeded ?? 0} hint={`${summary?.answerSheetProcessing.total ?? 0} uploaded`} icon={<CheckCircle2 size={20} />} />
            <StatCard label="Avg Marks" value={formatNumber(summary?.marks.averageMarksObtained ?? 0, 2)} hint={formatPercent(summary?.marks.averagePercentage ?? 0)} icon={<BarChart3 size={20} />} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="card">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-display text-base font-semibold text-slate-900">Assigned Subjects</h2>
                <Link to="/teacher/subjects" className="text-xs font-medium text-primary-600 hover:text-primary-700">View all →</Link>
              </div>
              {subjects.length === 0 ? (
                <p className="text-sm text-slate-500 py-4">No subjects have been added to your institution yet.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {subjects.slice(0, 6).map((subject) => (
                    <li key={subject.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium text-slate-900">{subject.name}</p>
                        {subject.code && <p className="text-xs text-slate-500">{subject.code}</p>}
                      </div>
                      <BookOpen size={16} className="text-slate-300 shrink-0" />
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="card">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-display text-base font-semibold text-slate-900">Exams</h2>
                <Link to="/teacher/exams" className="text-xs font-medium text-primary-600 hover:text-primary-700">View all →</Link>
              </div>
              {exams.length === 0 ? (
                <p className="text-sm text-slate-500 py-4">No exams have been created yet.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {exams.slice(0, 6).map((exam) => (
                    <li key={exam.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">{exam.name}</p>
                        <p className="text-xs text-slate-500">{formatDate(exam.examDate)}</p>
                      </div>
                      <StatusBadge status={exam.status} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Link to="/teacher/question-papers" className="card hover:border-primary-300 transition-colors">
              <Upload size={20} className="text-primary-600 mb-2" />
              <h3 className="font-display text-sm font-semibold text-slate-900">Import Question Paper</h3>
              <p className="text-xs text-slate-500 mt-1">Upload a PDF and review extracted questions.</p>
            </Link>
            <Link to="/teacher/answer-sheets" className="card hover:border-primary-300 transition-colors">
              <ClipboardList size={20} className="text-primary-600 mb-2" />
              <h3 className="font-display text-sm font-semibold text-slate-900">Upload Answer Sheets</h3>
              <p className="text-xs text-slate-500 mt-1">Track submission and evaluation status.</p>
            </Link>
            <Link to="/teacher/results" className="card hover:border-primary-300 transition-colors">
              <BarChart3 size={20} className="text-primary-600 mb-2" />
              <h3 className="font-display text-sm font-semibold text-slate-900">View Results</h3>
              <p className="text-xs text-slate-500 mt-1">Inspect awarded marks and question-wise feedback.</p>
            </Link>
          </div>

          <div className="card">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-base font-semibold text-slate-900">Recent Answer Sheets</h2>
              <Link to="/teacher/answer-sheets" className="text-sm font-medium text-primary-600 hover:text-primary-700">View all →</Link>
            </div>
            {recentSheets.length === 0 ? (
              <EmptyState icon={<ClipboardList size={34} />} title="No answer sheets yet" description="Upload answer sheets to begin evaluation." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="border-b border-slate-200">
                    <tr>
                      <th className="table-header">Student</th>
                      <th className="table-header">Roll</th>
                      <th className="table-header">Uploaded</th>
                      <th className="table-header">Status</th>
                      <th className="table-header text-right">Results</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {recentSheets.map((sheet) => (
                      <tr key={sheet.id} className="hover:bg-slate-50/60">
                        <td className="table-cell font-medium text-slate-900">{sheet.studentName}</td>
                        <td className="table-cell">{sheet.studentRoll ?? '—'}</td>
                        <td className="table-cell">{formatDate(sheet.createdAt)}</td>
                        <td className="table-cell"><StatusBadge status={sheet.submissionStatus} /></td>
                        <td className="table-cell text-right">
                          {results.some((result) => result.answerSheetId === sheet.id) ? (
                            <Link to={`/teacher/results?sheet=${sheet.id}`} className="text-primary-600 hover:text-primary-700 text-sm font-medium">
                              View
                            </Link>
                          ) : <span className="text-xs text-slate-400">Pending</span>}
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
