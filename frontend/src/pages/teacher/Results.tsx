import { useState, useEffect } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import { api, getApiData, getApiErrorMessage } from '../../services/api'
import { useToast } from '../../context/ToastContext'
import { FileText, Loader2, ChevronLeft } from 'lucide-react'

interface QuestionPaper {
  id: string
  title: string
  maxMarks: number
}

interface EvaluationDetail {
  id?: string
  questionId: string
  order: number
  maxMarks: number
  marksObtained: number
  similarityScore: number
  extractedAnswer: string
}

interface EvaluationResult {
  id: string
  studentName: string
  studentRoll: string | null
  totalMarksObtained: number
  maxTotalMarks: number
  createdAt: string
  questionResults?: EvaluationDetail[]
}

export default function Results() {
  const { showError } = useToast()
  const [searchParams] = useSearchParams()
  const sheetId = searchParams.get('sheet')
  const paperId = searchParams.get('paper')
  const [papers, setPapers] = useState<QuestionPaper[]>([])
  const [selectedPaper, setSelectedPaper] = useState<string | null>(paperId || null)
  const [sheet, setSheet] = useState<EvaluationResult | null>(null)
  const [sheets, setSheets] = useState<EvaluationResult[]>([])
  const [loading, setLoading] = useState(true)


  useEffect(() => {
    loadPapers()
  }, [])

  useEffect(() => {
    if (sheetId) loadSheet(sheetId)
    else if (selectedPaper) loadAllSheets(selectedPaper)
    else setSheets([]) // Clear sheets if no paper selected
  }, [sheetId, selectedPaper])

  const loadPapers = async () => {
    try {
      const res = await api.get('/api/academic/question-papers')
      const payload = getApiData<{ questionPapers: QuestionPaper[] }>(res)
      setPapers(payload.questionPapers ?? [])
      if (!selectedPaper && !sheetId && payload.questionPapers?.length) {
        setSelectedPaper(payload.questionPapers[0].id)
      }
    } catch (err: any) {
      setPapers([])
      showError(getApiErrorMessage(err, 'Failed to load question papers. Please try again.'))
    }
  }

  const loadSheet = async (id: string) => {
    setLoading(true)
    try {
      const res = await api.get(`/api/evaluations/results/${id}`)
      const payload = getApiData<{ result: EvaluationResult }>(res)
      setSheet(payload.result)
    } catch (err: any) {
      setSheet(null)
      showError(getApiErrorMessage(err, 'Failed to load evaluation sheet details.'))
    } finally {
      setLoading(false)
    }
  }

  const loadAllSheets = async (pid: string) => {
    setLoading(true)
    try {
      const res = await api.get('/api/evaluations/results', { params: { questionPaperId: pid } })
      const payload = getApiData<{ results: EvaluationResult[] }>(res)
      setSheets(payload.results ?? [])
      setSheet(null)
    } catch (err: any) {
      setSheets([])
      showError(getApiErrorMessage(err, 'Failed to load evaluation reports.'))
    } finally {
      setLoading(false)
    }
  }

  if (loading && !sheet && sheets.length === 0) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={40} className="animate-spin text-primary-600" />
      </div>
    )
  }

  if (sheetId && sheet) {
    return (
      <div className="space-y-8">
        <div className="flex items-center gap-4">
          <Link to="/teacher/results" className="text-slate-500 hover:text-slate-900 transition">
            <ChevronLeft size={24} />
          </Link>
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900">{sheet.studentName}</h1>
            <p className="text-slate-500">Evaluation Results</p>
          </div>
        </div>

        <div className="card">
          <div className="flex justify-between items-center mb-6">
            <div>
              <p className="text-slate-500 text-sm font-medium">Total Marks Obtained</p>
              <div className="flex items-center gap-4 mt-1">
                <p className="text-2xl font-bold text-slate-900">
                  {sheet.totalMarksObtained.toFixed(2)}
                </p>
                <span className="px-3 py-1.5 rounded-lg text-sm font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                  Read-only result
                </span>
              </div>
            </div>
            <div className="text-right">
              <p className="text-slate-400 text-xs font-semibold uppercase tracking-wider">Exam</p>
              <p className="text-slate-800 font-bold mt-0.5">Answer Sheet Result</p>
            </div>
          </div>

          {sheet.questionResults && sheet.questionResults.length > 0 ? (
            <div className="space-y-4">
              <h3 className="font-display font-semibold text-slate-900">Question-wise Breakdown</h3>
              {sheet.questionResults.map((a, idx) => (
                <div
                  key={a.questionId || idx}
                  className="p-4 rounded-lg bg-slate-50 border border-slate-200"
                >
                  <div className="flex justify-between items-start mb-2">
                    <span className="text-slate-655 font-bold text-slate-900">Question {a.order || idx + 1}</span>
                    <span className="text-primary-655 text-primary-600 font-bold whitespace-nowrap">
                      {a.marksObtained} / {a.maxMarks} marks
                    </span>
                  </div>
                  <div className="border-t border-slate-200 pt-3">
                    <span className="text-[10px] uppercase tracking-wider font-bold text-slate-400 block mb-1">Student's Answer:</span>
                    {a.extractedAnswer ? (
                      <p className="text-slate-800 text-sm whitespace-pre-wrap leading-relaxed">{a.extractedAnswer}</p>
                    ) : (
                      <p className="text-slate-400 text-sm italic">No answer mapped</p>
                    )}
                  </div>
                  <div className="mt-3 flex justify-end">
                    <span className="text-xs bg-indigo-50 text-indigo-600 font-semibold px-2 py-1 rounded">
                      Similarity: {(a.similarityScore * 100).toFixed(0)}%
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-center text-slate-500">
              <FileText className="mx-auto mb-2 opacity-30" size={32} />
              <p>No details found.</p>
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">Results</h1>
        <p className="text-slate-500 mt-1">Review and edit evaluation results</p>
      </div>

      {!sheetId && (
        <div className="card">
          <label className="block text-sm font-semibold text-slate-700 mb-2">Select Question Paper</label>
          <select
            value={selectedPaper ?? ''}
            onChange={(e) => {
               const val = e.target.value ? e.target.value : null
               setSelectedPaper(val)
               if (!val) setSheets([])
            }}
            className="input-field max-w-md"
          >
            <option value="">-- Select --</option>
            {papers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="grid gap-4">
        {sheets.map((s) => (
          <Link
            key={s.id}
            to={`/teacher/results?sheet=${s.id}`}
            className="card flex items-center justify-between hover:border-primary-500 hover:shadow-md transition-all group"
          >
            <div className="flex items-center gap-4">
              <div className="p-3 rounded-lg bg-indigo-50 text-indigo-650">
                <FileText size={24} />
              </div>
              <div>
                <h3 className="font-display font-semibold text-slate-800 group-hover:text-primary-600 transition">
                  {s.studentName}
                </h3>
                <p className="text-slate-550 text-sm mt-0.5 text-slate-500">
                  {s.totalMarksObtained.toFixed(2)} marks obtained
                </p>
              </div>
            </div>
            <span className="text-slate-400 group-hover:text-primary-600 font-semibold transition text-sm">View Details →</span>
          </Link>
        ))}
          {selectedPaper && sheets.length === 0 && (
            <div className="card text-center py-12 text-slate-500 bg-white">
              <FileText size={48} className="mx-auto mb-4 opacity-30 text-slate-400" />
              <p>No evaluated answer sheets yet for this paper.</p>
              <Link to={`/teacher/answer-sheets?paper=${selectedPaper}`} className="text-primary-600 font-semibold mt-2 inline-block hover:text-primary-750">
                Upload and evaluate sheets
              </Link>
            </div>
          )}
          {!selectedPaper && (
            <div className="card text-center py-12 text-slate-500 bg-white">
              <FileText size={48} className="mx-auto mb-4 opacity-30 text-slate-400" />
              <p>Please select a Question Paper from the dropdown above to view its results.</p>
            </div>
          )}
        </div>
      </div>
    )
  }
