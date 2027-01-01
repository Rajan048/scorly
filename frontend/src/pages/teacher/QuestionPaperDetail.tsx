import { useState, useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import { api, getApiData, getApiErrorMessage } from '../../services/api'
import { useToast } from '../../context/ToastContext'
import { ChevronLeft, Loader2, Edit2, Save, X } from 'lucide-react'

interface Question {
  id: string
  text: string
  marks: number
  expectedAnswer: string | null
  order: number
}

interface QuestionPaper {
  id: string
  title: string
  subjectId: string
  examId: string
  maxMarks: number
  totalQuestionMarks: number
  questionCount: number
  status: 'draft' | 'published'
  questions: Question[]
}

export default function QuestionPaperDetail() {
  const { showSuccess, showError } = useToast()
  const { id } = useParams()
  const [paper, setPaper] = useState<QuestionPaper | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [isEditing, setIsEditing] = useState(false)
  const [editedQuestions, setEditedQuestions] = useState<Question[]>([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (id) loadPaper(id)
  }, [id])

  const loadPaper = async (paperId: string) => {
    setLoading(true)
    setLoadError('')
    try {
      const [paperRes, questionsRes] = await Promise.all([
        api.get(`/api/academic/question-papers/${paperId}`),
        api.get(`/api/academic/question-papers/${paperId}/questions`),
      ])
      const paperPayload = getApiData<{ questionPaper: Omit<QuestionPaper, 'questions'> }>(paperRes)
      const questionPayload = getApiData<{ questions: Question[] }>(questionsRes)
      setPaper({ ...paperPayload.questionPaper, questions: questionPayload.questions ?? [] })
    } catch (err: any) {
      setPaper(null)
      const msg = getApiErrorMessage(err, 'Failed to load question paper details.')
      setLoadError(msg)
      showError(msg)
    } finally {
      setLoading(false)
    }
  }

  const handleStartEdit = () => {
    if (paper?.questions) {
      setEditedQuestions(JSON.parse(JSON.stringify(paper.questions)))
      setIsEditing(true)
    }
  }

  const handleCancelEdit = () => {
    setIsEditing(false)
  }

  const handleSaveEdit = async () => {
    if (!paper) return
    for (const q of editedQuestions) {
      if (!q.text.trim()) {
        showError('Question text cannot be empty.')
        return
      }
      if (q.marks <= 0) {
        showError('Marks must be greater than zero for all questions.')
        return
      }
    }
    setSaving(true)
    try {
      await Promise.all(editedQuestions.map((q) => api.patch(
        `/api/academic/question-papers/${paper.id}/questions/${q.id}`,
        { text: q.text, marks: q.marks, order: q.order },
      )))
      await loadPaper(paper.id)
      setIsEditing(false)
      showSuccess('Questions and marks updated successfully!')
    } catch (err: any) {
      showError(getApiErrorMessage(err, 'Failed to update questions'))
    } finally {
      setSaving(false)
    }
  }

  const handleQuestionChange = (index: number, field: 'text' | 'marks', value: any) => {
    const updated = [...editedQuestions]
    if (field === 'marks') {
      updated[index].marks = parseFloat(value) || 0
    } else {
      updated[index].text = value
    }
    setEditedQuestions(updated)
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={40} className="animate-spin text-primary-600" />
      </div>
    )
  }

  if (loadError || !paper) {
    return (
      <div className="card text-center py-12 max-w-lg mx-auto mt-8">
        <div className="w-12 h-12 rounded-full bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto mb-4">
          <X size={24} />
        </div>
        <h3 className="font-display font-semibold text-lg text-slate-900 mb-1">Error Loading Paper</h3>
        <p className="text-slate-500 text-sm mb-6">{loadError || 'The requested question paper could not be found.'}</p>
        <div className="flex gap-3 justify-center">
          {id && (
            <button onClick={() => loadPaper(id)} className="btn-primary text-sm">
              Try Again
            </button>
          )}
          <Link to="/teacher/question-papers" className="btn-secondary text-sm">
            Back to Papers
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <div className="flex items-center gap-4">
        <Link to="/teacher/question-papers" className="text-slate-500 hover:text-slate-900 transition">
          <ChevronLeft size={24} />
        </Link>
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">{paper.title}</h1>
          <p className="text-slate-500">{paper.status} • {paper.maxMarks} marks</p>
        </div>
      </div>

      <div className="flex justify-between items-center">
        <h2 className="font-display text-lg font-bold text-slate-900">Extracted Questions</h2>
        <div className="flex gap-2">
          {isEditing ? (
            <>
              <button
                onClick={handleSaveEdit}
                disabled={saving}
                className="btn-primary flex items-center gap-2"
              >
                {saving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
                Save Marks
              </button>
              <button
                onClick={handleCancelEdit}
                disabled={saving}
                className="btn-secondary flex items-center gap-2"
              >
                <X size={18} />
                Cancel
              </button>
            </>
          ) : (
            <>
              {paper.questions && paper.questions.length > 0 && (
                <button
                  onClick={handleStartEdit}
                  className="btn-secondary flex items-center gap-2"
                >
                  <Edit2 size={18} />
                  Edit Marks
                </button>
              )}
              <Link
                to={`/teacher/answer-sheets?paper=${paper.id}`}
                className="btn-primary flex items-center gap-2"
              >
                Go to Answer Sheets
              </Link>
            </>
          )}
        </div>
      </div>

      <div className="space-y-4">
        {isEditing ? (
          editedQuestions.map((q, idx) => (
            <div key={q.id} className="card space-y-3">
              <div className="flex gap-4 items-start">
                <span className="text-primary-600 font-bold mt-2">Q{idx + 1}</span>
                <div className="flex-1 space-y-2">
                  <textarea
                    value={q.text}
                    onChange={(e) => handleQuestionChange(idx, 'text', e.target.value)}
                    rows={2}
                    className="input-field w-full font-medium"
                  />
                  <div className="flex items-center gap-2">
                    <label className="text-slate-500 text-sm font-semibold">Marks:</label>
                    <input
                      type="number"
                      value={q.marks}
                      onChange={(e) => handleQuestionChange(idx, 'marks', e.target.value)}
                      className="input-field w-24"
                      min={0}
                      step={0.5}
                    />
                  </div>
                </div>
              </div>
            </div>
          ))
        ) : (
          paper.questions?.map((q, idx) => (
            <div key={q.id} className="card">
              <div className="flex justify-between items-start">
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-primary-600 font-semibold">Q{idx + 1}</span>
                    <span className="text-slate-400 text-sm">({q.marks} marks)</span>
                  </div>
                  <p className="text-slate-800 font-medium mb-3">{q.text}</p>
                  {q.expectedAnswer && (
                    <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80">
                      <p className="text-[10px] uppercase tracking-wider font-bold text-slate-400 mb-1.5">AI Reference Answer</p>
                      <p className="text-slate-655 text-sm whitespace-pre-wrap text-slate-600">{q.expectedAnswer}</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
        {(!paper.questions || paper.questions.length === 0) && (
          <div className="card text-center py-12 text-slate-400">
            <p>Could not extract questions from this paper.</p>
          </div>
        )}
      </div>
    </div>
  )
}
