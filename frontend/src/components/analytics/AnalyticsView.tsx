import { useCallback, useEffect, useState } from 'react'
import { api, getApiData, getApiErrorMessage } from '../../services/api'
import { useToast } from '../../context/ToastContext'
import { dateInputToIso, formatNumber, formatPercent, toDateInputValue } from '../../lib/format'
import type {
  AnalyticsSummary, Exam, ExamStatistics, PaginatedStats,
  QuestionPaper, QuestionPaperStatistics, Subject, TeacherStatistics,
} from '../../lib/types'
import {
  BarChart, EmptyState, ErrorState, LoadingBlock, Pagination, StatCard, StatusBadge,
  type BarDatum,
} from '../ui'
import { BarChart3, BookOpen, CheckCircle2, ClipboardList, FileText, Users, XCircle } from 'lucide-react'

export type AnalyticsScope = 'teacher' | 'institution' | 'platform'

type Tab = 'summary' | 'exams' | 'questionPapers' | 'teachers'

const PAGE_SIZE = 20

export default function AnalyticsView({ scope, institutionId }: {
  scope: AnalyticsScope
  institutionId?: string
}) {
  const { showError } = useToast()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [examId, setExamId] = useState('')
  const [subjectId, setSubjectId] = useState('')
  const [questionPaperId, setQuestionPaperId] = useState('')
  const [tab, setTab] = useState<Tab>('summary')
  const [page, setPage] = useState(1)

  const [summary, setSummary] = useState<AnalyticsSummary | null>(null)
  const [exams, setExams] = useState<PaginatedStats<ExamStatistics> | null>(null)
  const [papers, setPapers] = useState<PaginatedStats<QuestionPaperStatistics> | null>(null)
  const [teachers, setTeachers] = useState<PaginatedStats<TeacherStatistics> | null>(null)
  const [subjectOptions, setSubjectOptions] = useState<Subject[]>([])
  const [examOptions, setExamOptions] = useState<Exam[]>([])
  const [paperOptions, setPaperOptions] = useState<QuestionPaper[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filterError, setFilterError] = useState('')

  const basePath = scope === 'teacher' ? '/api/analytics/teachers/me' : '/api/analytics/institution'
  const canUseAcademicFilters = scope !== 'platform'

  const queryParams = (): Record<string, string | number> => {
    const params: Record<string, string | number> = {}
    const fromIso = dateInputToIso(from)
    const toIso = dateInputToIso(to, true)
    if (fromIso) params.from = fromIso
    if (toIso) params.to = toIso
    if (scope === 'platform') {
      if (!institutionId) throw new Error('Select an institution to view analytics.')
      params.institutionId = institutionId
    }
    if (canUseAcademicFilters) {
      if (examId) params.examId = examId
      if (subjectId) params.subjectId = subjectId
      if (questionPaperId) params.questionPaperId = questionPaperId
    }
    return params
  }

  const validateFilters = (): string => {
    if (from && to && from > to) return 'Start date must be on or before end date.'
    if (from) {
      const spanMs = (to ? new Date(`${to}T23:59:59.999`).getTime() : Date.now()) - new Date(`${from}T00:00:00.000`).getTime()
      if (spanMs > 366 * 24 * 60 * 60 * 1000) return 'Date range cannot exceed 366 days.'
    }
    if (scope === 'platform' && !institutionId) return 'Select an institution to view analytics.'
    return ''
  }

  const load = useCallback(async () => {
    const validation = validateFilters()
    if (validation) {
      setFilterError(validation)
      setError('')
      setLoading(false)
      return
    }
    setFilterError('')
    setError('')
    setLoading(true)
    try {
      const params = queryParams()
      const listParams = { ...params, page, pageSize: PAGE_SIZE }
      const requests: Promise<{ data?: unknown }>[] = [api.get(`${basePath}${scope === 'teacher' ? '' : '/summary'}`, { params })]
      if (tab === 'exams') requests.push(api.get(`${basePath}/exams`, { params: listParams }))
      if (tab === 'questionPapers') requests.push(api.get(`${basePath}/question-papers`, { params: listParams }))
      if (tab === 'teachers' && scope !== 'teacher') requests.push(api.get('/api/analytics/teachers', { params: listParams }))

      const responses = await Promise.all(requests)
      const summaryResponse = responses[0]
      setSummary(getApiData<{ summary: AnalyticsSummary }>(summaryResponse).summary)
      if (tab === 'exams') setExams(getApiData<PaginatedStats<ExamStatistics>>(responses[1]))
      if (tab === 'questionPapers') setPapers(getApiData<PaginatedStats<QuestionPaperStatistics>>(responses[1]))
      if (tab === 'teachers' && scope !== 'teacher') setTeachers(getApiData<PaginatedStats<TeacherStatistics>>(responses[responses.length - 1]))
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Failed to load analytics.')
      setError(msg)
      showError(msg)
    } finally {
      setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, institutionId, tab, page, from, to, examId, subjectId, questionPaperId, basePath])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    if (!canUseAcademicFilters) return
    Promise.all([
      api.get('/api/academic/subjects'),
      api.get('/api/academic/exams'),
      api.get('/api/academic/question-papers'),
    ]).then(([s, e, p]) => {
      setSubjectOptions(getApiData<{ subjects: Subject[] }>(s).subjects ?? [])
      setExamOptions(getApiData<{ exams: Exam[] }>(e).exams ?? [])
      setPaperOptions(getApiData<{ questionPapers: QuestionPaper[] }>(p).questionPapers ?? [])
    }).catch(() => {
      setSubjectOptions([])
      setExamOptions([])
      setPaperOptions([])
    })
  }, [canUseAcademicFilters, scope, institutionId])

  useEffect(() => { setPage(1) }, [tab, from, to, examId, subjectId, questionPaperId, institutionId])

  const resetFilters = () => {
    setFrom('')
    setTo('')
    setExamId('')
    setSubjectId('')
    setQuestionPaperId('')
    setFilterError('')
  }

  const statusBars = (stats: Record<string, number> | undefined): BarDatum[] =>
    Object.entries(stats ?? {}).map(([label, value]) => ({ label, value }))

  return (
    <div className="space-y-6">
      <div className="card space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900">Filters</h2>
            <p className="text-xs text-slate-500">All figures come from real persisted records. Maximum window: 366 days.</p>
          </div>
          <button type="button" onClick={resetFilters} className="text-xs font-medium text-primary-600 hover:text-primary-700 self-start sm:self-auto">
            Reset filters
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
          <div>
            <label htmlFor="analytics-from" className="label-field">From</label>
            <input id="analytics-from" type="date" className="input-field" value={from} max={to || toDateInputValue(new Date())} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <label htmlFor="analytics-to" className="label-field">To</label>
            <input id="analytics-to" type="date" className="input-field" value={to} min={from} max={toDateInputValue(new Date())} onChange={(e) => setTo(e.target.value)} />
          </div>
          {canUseAcademicFilters && (
            <>
              <div>
                <label htmlFor="analytics-subject" className="label-field">Subject</label>
                <select id="analytics-subject" className="input-field" value={subjectId} onChange={(e) => { setSubjectId(e.target.value); setExamId(''); setQuestionPaperId('') }}>
                  <option value="">All subjects</option>
                  {subjectOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="analytics-exam" className="label-field">Exam</label>
                <select id="analytics-exam" className="input-field" value={examId} onChange={(e) => { setExamId(e.target.value); setQuestionPaperId('') }}>
                  <option value="">All exams</option>
                  {examOptions.filter((e) => !subjectId || e.subjectId === subjectId).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="analytics-paper" className="label-field">Question Paper</label>
                <select id="analytics-paper" className="input-field" value={questionPaperId} onChange={(e) => setQuestionPaperId(e.target.value)}>
                  <option value="">All papers</option>
                  {paperOptions.filter((p) => (!subjectId || p.subjectId === subjectId) && (!examId || p.examId === examId)).map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                </select>
              </div>
            </>
          )}
        </div>
        {filterError && <p role="alert" className="text-sm text-rose-700">{filterError}</p>}
      </div>

      {error ? <ErrorState message={error} onRetry={load} /> : loading ? (
        <LoadingBlock label="Loading analytics…" />
      ) : (
        <>
          <div className="card flex gap-1.5 overflow-x-auto">
            {([
              ['summary', 'Summary'],
              ['exams', 'Exams'],
              ['questionPapers', 'Question Papers'],
              ...(scope !== 'teacher' ? [['teachers', 'Teachers']] : []),
            ] as [Tab, string][]).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`px-3.5 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                  tab === key ? 'bg-primary-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'summary' && summary && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard label="Subjects" value={summary.academic.subjectCount} icon={<BookOpen size={20} />} />
                <StatCard label="Exams" value={summary.academic.exams.total} icon={<ClipboardList size={20} />} />
                <StatCard label="Question Papers" value={summary.academic.questionPapers.total} hint={`${summary.academic.questionCount} questions`} icon={<FileText size={20} />} />
                <StatCard label="Results" value={summary.marks.resultCount} hint={`Avg ${formatNumber(summary.marks.averageMarksObtained, 2)} marks · ${formatPercent(summary.marks.averagePercentage)}`} icon={<BarChart3 size={20} />} />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <BarChart title="Answer Sheet Processing" data={statusBars(summary.answerSheetProcessing.byStatus)} />
                <BarChart title="Evaluation Jobs" data={statusBars(summary.evaluations.byStatus)} />
                <BarChart title="Exams by Status" data={statusBars(summary.academic.exams.byStatus)} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard label="Sheets Uploaded" value={summary.answerSheetProcessing.total} icon={<ClipboardList size={20} />} />
                <StatCard label="Sheets Processed" value={summary.answerSheetProcessing.succeeded} hint={`${formatPercent(summary.answerSheetProcessing.successRate)} success rate`} icon={<CheckCircle2 size={20} />} />
                <StatCard label="Sheets Failed" value={summary.answerSheetProcessing.failed} hint={`${formatPercent(summary.answerSheetProcessing.failureRate)} failure rate`} icon={<XCircle size={20} />} />
                <StatCard label="Avg Similarity" value={formatPercent(summary.marks.averageSimilarityScore)} icon={<Users size={20} />} />
              </div>
            </div>
          )}

          {tab === 'exams' && (
            <div className="card">
              <h2 className="font-display text-base font-semibold text-slate-900 mb-4">Exam Statistics</h2>
              {!exams || exams.items.length === 0 ? (
                <EmptyState title="No exam statistics" description="No exams match the selected filters." />
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead className="border-b border-slate-200">
                        <tr>
                          <th className="table-header">Exam</th>
                          <th className="table-header">Status</th>
                          <th className="table-header">Papers</th>
                          <th className="table-header">Sheets</th>
                          <th className="table-header">Succeeded</th>
                          <th className="table-header">Failed</th>
                          <th className="table-header">Avg Marks</th>
                          <th className="table-header">Avg %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {exams.items.map((item) => (
                          <tr key={item.examId} className="hover:bg-slate-50/60">
                            <td className="table-cell font-medium text-slate-900">{item.name}</td>
                            <td className="table-cell"><StatusBadge status={item.status} /></td>
                            <td className="table-cell tabular-nums">{item.questionPaperCount}</td>
                            <td className="table-cell tabular-nums">{item.answerSheetProcessing.total}</td>
                            <td className="table-cell tabular-nums">{item.answerSheetProcessing.succeeded}</td>
                            <td className="table-cell tabular-nums">{item.answerSheetProcessing.failed}</td>
                            <td className="table-cell tabular-nums">{formatNumber(item.marks.averageMarksObtained, 2)}</td>
                            <td className="table-cell tabular-nums">{formatPercent(item.marks.averagePercentage)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Pagination pagination={exams.pagination} onChange={setPage} />
                </>
              )}
            </div>
          )}

          {tab === 'questionPapers' && (
            <div className="card">
              <h2 className="font-display text-base font-semibold text-slate-900 mb-4">Question Paper Statistics</h2>
              {!papers || papers.items.length === 0 ? (
                <EmptyState title="No question paper statistics" description="No question papers match the selected filters." />
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead className="border-b border-slate-200">
                        <tr>
                          <th className="table-header">Paper</th>
                          <th className="table-header">Status</th>
                          <th className="table-header">Questions</th>
                          <th className="table-header">Max Marks</th>
                          <th className="table-header">Sheets</th>
                          <th className="table-header">Succeeded</th>
                          <th className="table-header">Failed</th>
                          <th className="table-header">Avg Marks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {papers.items.map((item) => (
                          <tr key={item.questionPaperId} className="hover:bg-slate-50/60">
                            <td className="table-cell font-medium text-slate-900">{item.title}</td>
                            <td className="table-cell"><StatusBadge status={item.status} /></td>
                            <td className="table-cell tabular-nums">{item.questionCount}</td>
                            <td className="table-cell tabular-nums">{item.maxMarks}</td>
                            <td className="table-cell tabular-nums">{item.answerSheetProcessing.total}</td>
                            <td className="table-cell tabular-nums">{item.answerSheetProcessing.succeeded}</td>
                            <td className="table-cell tabular-nums">{item.answerSheetProcessing.failed}</td>
                            <td className="table-cell tabular-nums">{formatNumber(item.marks.averageMarksObtained, 2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Pagination pagination={papers.pagination} onChange={setPage} />
                </>
              )}
            </div>
          )}

          {tab === 'teachers' && scope !== 'teacher' && (
            <div className="card">
              <h2 className="font-display text-base font-semibold text-slate-900 mb-4">Teacher Performance</h2>
              {!teachers || teachers.items.length === 0 ? (
                <EmptyState title="No teacher statistics" description="No teacher activity matches the selected filters." />
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead className="border-b border-slate-200">
                        <tr>
                          <th className="table-header">Teacher</th>
                          <th className="table-header">Sheets</th>
                          <th className="table-header">Succeeded</th>
                          <th className="table-header">Failed</th>
                          <th className="table-header">Results</th>
                          <th className="table-header">Avg Marks</th>
                          <th className="table-header">Avg %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {teachers.items.map((item) => (
                          <tr key={item.teacherId} className="hover:bg-slate-50/60">
                            <td className="table-cell">
                              <div className="font-medium text-slate-900">{item.teacherName ?? 'Unknown teacher'}</div>
                              {item.teacherEmail && <div className="text-xs text-slate-500">{item.teacherEmail}</div>}
                            </td>
                            <td className="table-cell tabular-nums">{item.answerSheetProcessing.total}</td>
                            <td className="table-cell tabular-nums">{item.answerSheetProcessing.succeeded}</td>
                            <td className="table-cell tabular-nums">{item.answerSheetProcessing.failed}</td>
                            <td className="table-cell tabular-nums">{item.marks.resultCount}</td>
                            <td className="table-cell tabular-nums">{formatNumber(item.marks.averageMarksObtained, 2)}</td>
                            <td className="table-cell tabular-nums">{formatPercent(item.marks.averagePercentage)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Pagination pagination={teachers.pagination} onChange={setPage} />
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
