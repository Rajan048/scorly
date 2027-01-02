import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, getApiData, getApiErrorMessage } from '../../services/api'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { formatDate, formatNumber, formatPercent } from '../../lib/format'
import type { EvaluationResult, QuestionPaper } from '../../lib/types'
import { BarChart3, ChevronLeft, FileText } from 'lucide-react'
import { EmptyState, ErrorState, LoadingBlock, PageHeader } from '../../components/ui'

export default function Results() {
  const { user } = useAuth()
  const { showError } = useToast()
  const base = user?.role === 'institution_admin' ? '/admin' : '/teacher'
  const [searchParams] = useSearchParams()
  const sheetParam = searchParams.get('sheet')
  const resultParam = searchParams.get('result')
  const paperParam = searchParams.get('paper')

  const [papers, setPapers] = useState<QuestionPaper[]>([])
  const [paperId, setPaperId] = useState(paperParam ?? '')
  const [results, setResults] = useState<EvaluationResult[]>([])
  const [detail, setDetail] = useState<EvaluationResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    api.get('/api/academic/question-papers')
      .then((res) => {
        const items = getApiData<{ questionPapers: QuestionPaper[] }>(res).questionPapers ?? []
        setPapers(items)
        if (!paperParam && !sheetParam && !resultParam && items.length) setPaperId(items[0].id)
      })
      .catch(() => setPapers([]))
  }, [paperParam, sheetParam, resultParam])

  const loadDetail = useCallback(async (id: string, mode: 'result' | 'sheet') => {
    setLoading(true)
    setError('')
    try {
      let response
      if (mode === 'sheet') {
        try {
          response = await api.get(`/api/evaluations/answer-sheets/${id}/result`)
        } catch (err: any) {
          if (err?.response?.status !== 404) throw err
          response = await api.get(`/api/evaluations/results/${id}`)
        }
      } else {
        response = await api.get(`/api/evaluations/results/${id}`)
      }
      setDetail(getApiData<{ result: EvaluationResult }>(response).result)
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Failed to load evaluation result.')
      setError(msg)
      setDetail(null)
      showError(msg)
    } finally {
      setLoading(false)
    }
  }, [showError])

  const loadResults = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await api.get('/api/evaluations/results', {
        params: paperId ? { questionPaperId: paperId } : {},
      })
      setResults(getApiData<{ results: EvaluationResult[] }>(response).results ?? [])
      setDetail(null)
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Failed to load evaluation results.')
      setError(msg)
      setResults([])
      showError(msg)
    } finally {
      setLoading(false)
    }
  }, [paperId, showError])

  useEffect(() => {
    if (resultParam) loadDetail(resultParam, 'result')
    else if (sheetParam) loadDetail(sheetParam, 'sheet')
    else loadResults()
  }, [resultParam, sheetParam, loadDetail, loadResults])

  if (loading) return <LoadingBlock label="Loading results…" />

  if (resultParam || sheetParam) {
    return (
      <div className="space-y-6">
        <Link to={`${base}/results`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
          <ChevronLeft size={18} /> Back to Results
        </Link>
        {error || !detail ? (
          <ErrorState message={error || 'Evaluation result not found.'} onRetry={() => (resultParam || sheetParam) && loadDetail((resultParam || sheetParam)!, resultParam ? 'result' : 'sheet')} />
        ) : (
          <>
            <PageHeader
              title={detail.studentName}
              description={`${detail.studentRoll ? `Roll ${detail.studentRoll} · ` : ''}Evaluated ${formatDate(detail.createdAt)}`}
            />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="card">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Marks Obtained</p>
                <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                  {formatNumber(detail.totalMarksObtained, 2)} / {formatNumber(detail.maxTotalMarks, 2)}
                </p>
              </div>
              <div className="card">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Percentage</p>
                <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                  {detail.maxTotalMarks > 0 ? formatPercent(detail.totalMarksObtained / detail.maxTotalMarks) : '—'}
                </p>
              </div>
              <div className="card">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Questions Evaluated</p>
                <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{detail.questionResults?.length ?? 0}</p>
              </div>
            </div>

            <div className="card">
              <h2 className="font-display text-base font-semibold text-slate-900 mb-4">Question-wise Breakdown</h2>
              {!detail.questionResults || detail.questionResults.length === 0 ? (
                <EmptyState title="No question details" description="This result has no question-wise breakdown." />
              ) : (
                <div className="space-y-4">
                  {detail.questionResults.map((item, idx) => (
                    <div key={`${item.questionId}-${idx}`} className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="flex flex-wrap justify-between items-start gap-2 mb-2">
                        <span className="font-semibold text-slate-900 text-sm">Question {item.order || idx + 1}</span>
                        <span className="text-primary-700 font-semibold text-sm tabular-nums">
                          {formatNumber(item.marksObtained, 2)} / {formatNumber(item.maxMarks, 2)} marks
                        </span>
                      </div>
                      <div className="border-t border-slate-200 pt-3">
                        <p className="text-[10px] uppercase tracking-wider font-bold text-slate-400 mb-1">Extracted Answer</p>
                        {item.extractedAnswer ? (
                          <p className="text-slate-800 text-sm whitespace-pre-wrap leading-relaxed">{item.extractedAnswer}</p>
                        ) : (
                          <p className="text-slate-400 text-sm italic">No answer mapped</p>
                        )}
                      </div>
                      <div className="mt-3 flex justify-end">
                        <span className="text-xs bg-primary-50 text-primary-700 font-semibold px-2 py-1 rounded">
                          Similarity: {formatPercent(item.similarityScore, 0)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <p className="text-xs text-slate-400 mt-4 border-t border-slate-100 pt-3">
                Evaluation marks are generated by the automated evaluation service and are read-only.
              </p>
            </div>
          </>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Results" description="Review awarded marks and question-wise evaluation details" />

      <div className="card">
        <label htmlFor="results-paper" className="label-field">Question Paper</label>
        <select id="results-paper" className="input-field max-w-md" value={paperId} onChange={(e) => setPaperId(e.target.value)}>
          <option value="">All papers</option>
          {papers.map((paper) => <option key={paper.id} value={paper.id}>{paper.title}</option>)}
        </select>
      </div>

      {error ? <ErrorState message={error} onRetry={loadResults} /> : results.length === 0 ? (
        <EmptyState
          icon={<BarChart3 size={36} />}
          title="No evaluation results yet"
          description="Completed evaluations will appear here with marks and question-wise feedback."
          action={<Link to={`${base}/answer-sheets`} className="btn-secondary">Go to Answer Sheets</Link>}
        />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-slate-200">
              <tr>
                <th className="table-header">Student</th>
                <th className="table-header">Roll</th>
                <th className="table-header">Evaluated</th>
                <th className="table-header">Marks Obtained</th>
                <th className="table-header text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {results.map((result) => (
                <tr key={result.id} className="hover:bg-slate-50/60">
                  <td className="table-cell font-medium text-slate-900">
                    <FileText size={15} className="inline mr-2 text-primary-600" />
                    {result.studentName}
                  </td>
                  <td className="table-cell">{result.studentRoll ?? '—'}</td>
                  <td className="table-cell">{formatDate(result.createdAt)}</td>
                  <td className="table-cell tabular-nums font-medium text-slate-900">
                    {formatNumber(result.totalMarksObtained, 2)} / {formatNumber(result.maxTotalMarks, 2)}
                  </td>
                  <td className="table-cell text-right">
                    <Link to={`${base}/results?result=${result.id}`} className="text-xs font-medium text-primary-600 hover:text-primary-700">
                      View Details →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
