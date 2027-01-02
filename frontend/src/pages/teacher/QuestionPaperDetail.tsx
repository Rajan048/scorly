import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, getApiData, getApiErrorMessage } from '../../services/api'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import type { Question, QuestionPaper } from '../../lib/types'
import { ChevronLeft, Edit2, Save, X } from 'lucide-react'
import { EmptyState, ErrorState, LoadingBlock, PageHeader, StatusBadge } from '../../components/ui'

export default function QuestionPaperDetail() {
  const { user } = useAuth()
  const { showSuccess, showError } = useToast()
  const { id } = useParams()
  const base = user?.role === 'institution_admin' ? '/admin' : '/teacher'
  const [paper, setPaper] = useState<QuestionPaper | null>(null)
  const [questions, setQuestions] = useState<Question[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [isEditing, setIsEditing] = useState(false)
  const [editedQuestions, setEditedQuestions] = useState<Question[]>([])
  const [saving, setSaving] = useState(false)

  const loadPaper = useCallback(async (paperId: string) => {
    setLoading(true)
    setLoadError('')
    try {
      const [paperRes, questionsRes] = await Promise.all([
        api.get(`/api/academic/question-papers/${paperId}`),
        api.get(`/api/academic/question-papers/${paperId}/questions`),
      ])
      setPaper(getApiData<{ questionPaper: QuestionPaper }>(paperRes).questionPaper)
      setQuestions(getApiData<{ questions: Question[] }>(questionsRes).questions ?? [])
    } catch (err: any) {
      setPaper(null)
      setQuestions([])
      setLoadError(getApiErrorMessage(err, 'Failed to load question paper details.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { if (id) loadPaper(id) }, [id, loadPaper])

  const canEdit = paper && paper.status === 'draft'
    && (user?.role === 'institution_admin' || paper.createdBy === user?.id)

  const startEdit = () => {
    setEditedQuestions(questions.map((q) => ({ ...q })))
    setIsEditing(true)
  }

  const saveEdit = async () => {
    if (!paper) return
    for (const q of editedQuestions) {
      if (!q.text.trim() || q.marks <= 0) {
        showError('Every question must have text and marks greater than zero.')
        return
      }
    }
    const total = editedQuestions.reduce((sum, q) => sum + q.marks, 0)
    if (total > paper.maxMarks) {
      showError(`Total question marks (${total}) cannot exceed the paper maximum (${paper.maxMarks}).`)
      return
    }
    setSaving(true)
    try {
      for (const q of editedQuestions) {
        const original = questions.find((item) => item.id === q.id)
        if (!original || original.text !== q.text || original.marks !== q.marks || original.order !== q.order) {
          await api.patch(`/api/academic/question-papers/${paper.id}/questions/${q.id}`, {
            text: q.text,
            marks: q.marks,
            order: q.order,
          })
        }
      }
      await loadPaper(paper.id)
      setIsEditing(false)
      showSuccess('Questions updated.')
    } catch (err: any) {
      showError(getApiErrorMessage(err, 'Failed to update questions.'))
    } finally {
      setSaving(false)
    }
  }

  const changeQuestion = (index: number, field: 'text' | 'marks', value: string) => {
    setEditedQuestions((prev) => prev.map((q, idx) => idx === index
      ? { ...q, [field]: field === 'marks' ? Number(value) : value }
      : q))
  }

  if (loading) return <LoadingBlock label="Loading question paper…" />
  if (loadError || !paper) {
    return (
      <div className="space-y-6">
        <Link to={`${base}/question-papers`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
          <ChevronLeft size={18} /> Back to Question Papers
        </Link>
        <ErrorState message={loadError || 'Question paper not found.'} onRetry={() => id && loadPaper(id)} />
      </div>
    )
  }

  const editedTotal = editedQuestions.reduce((sum, q) => sum + (Number.isFinite(q.marks) ? q.marks : 0), 0)

  return (
    <div className="space-y-6">
      <Link to={`${base}/question-papers`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ChevronLeft size={18} /> Back to Question Papers
      </Link>

      <PageHeader
        title={paper.title}
        description={`${questions.length} extracted question(s) · ${paper.totalQuestionMarks} / ${paper.maxMarks} marks`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={paper.status} />
            {isEditing ? (
              <>
                <button type="button" onClick={saveEdit} disabled={saving} className="btn-primary">
                  {saving ? 'Saving…' : <><Save size={16} /> Save Changes</>}
                </button>
                <button type="button" onClick={() => setIsEditing(false)} disabled={saving} className="btn-secondary">
                  <X size={16} /> Cancel
                </button>
              </>
            ) : (
              <>
                {canEdit && questions.length > 0 && (
                  <button type="button" onClick={startEdit} className="btn-secondary">
                    <Edit2 size={16} /> Edit Questions
                  </button>
                )}
                <Link to={`${base}/answer-sheets?paper=${paper.id}`} className="btn-primary">
                  Go to Answer Sheets
                </Link>
              </>
            )}
          </div>
        }
      />

      {isEditing && (
        <div className={`card text-sm ${editedTotal > paper.maxMarks ? 'border-rose-300 bg-rose-50 text-rose-800' : 'text-slate-600'}`}>
          Total marks: <strong>{editedTotal}</strong> / {paper.maxMarks} maximum
          {editedTotal > paper.maxMarks && ' — reduce question marks before saving.'}
        </div>
      )}

      {questions.length === 0 ? (
        <EmptyState title="No extracted questions" description="No questions are stored for this question paper." />
      ) : (
        <div className="space-y-4">
          {isEditing ? editedQuestions.map((q, idx) => (
            <div key={q.id} className="card space-y-3">
              <div className="flex gap-4 items-start">
                <span className="text-primary-600 font-bold mt-2">Q{idx + 1}</span>
                <div className="flex-1 space-y-2">
                  <textarea
                    className="input-field w-full font-medium"
                    value={q.text}
                    onChange={(e) => changeQuestion(idx, 'text', e.target.value)}
                    rows={2}
                    maxLength={20000}
                  />
                  <div className="flex items-center gap-2">
                    <label className="text-slate-500 text-sm font-semibold">Marks:</label>
                    <input
                      type="number"
                      className="input-field w-28"
                      value={q.marks}
                      onChange={(e) => changeQuestion(idx, 'marks', e.target.value)}
                      min={0.01}
                      max={100000}
                      step={0.01}
                    />
                  </div>
                </div>
              </div>
            </div>
          )) : questions.map((q, idx) => (
            <div key={q.id} className="card">
              <div className="flex justify-between items-start gap-4 mb-2">
                <span className="text-primary-600 font-semibold">Q{q.order || idx + 1}</span>
                <span className="text-slate-500 text-sm">{q.marks} marks</span>
              </div>
              <p className="text-slate-800 font-medium whitespace-pre-wrap">{q.text}</p>
              {q.expectedAnswer && (
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80 mt-3">
                  <p className="text-[10px] uppercase tracking-wider font-bold text-slate-400 mb-1.5">Reference Answer</p>
                  <p className="text-slate-600 text-sm whitespace-pre-wrap">{q.expectedAnswer}</p>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
