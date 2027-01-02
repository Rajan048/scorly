import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, getApiData, getApiErrorMessage } from '../../services/api'
import { useToast } from '../../context/ToastContext'
import { AlertCircle, CheckCircle2, FileText, Loader2 } from 'lucide-react'
import { getApiErrorDetails } from '../../lib/format'
import type { Exam, Question, Subject } from '../../lib/types'
import { Modal } from '../ui'

interface ImportSuccess {
  questionPaper: { id: string; title: string; maxMarks: number }
  questionsImported: number
  totalQuestionMarks: number
  warnings: { referenceAnswersMissing: number; skippedDuplicates: number }
}

interface ValidationIssue {
  index: number
  field: string
  message: string
}

const MAX_FILE_BYTES = 10 * 1024 * 1024

export default function PaperImportModal({ subjects, exams, onClose, onImported, basePath = '/teacher' }: {
  subjects: Subject[]
  exams: Exam[]
  onClose: () => void
  onImported: () => void
  basePath?: string
}) {
  const { showError, showSuccess } = useToast()
  const [step, setStep] = useState<'form' | 'confirm' | 'result'>('form')
  const [form, setForm] = useState({
    subjectId: '',
    examId: '',
    title: '',
    maxMarks: '100',
    includeReferenceAnswers: true,
  })
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState('')
  const [issues, setIssues] = useState<ValidationIssue[]>([])
  const [marksInfo, setMarksInfo] = useState<{ expected?: number; extracted?: number } | null>(null)
  const [uploading, setUploading] = useState(false)
  const [result, setResult] = useState<ImportSuccess | null>(null)
  const [preview, setPreview] = useState<Question[]>([])
  const [previewLoading, setPreviewLoading] = useState(false)

  useEffect(() => {
    if (!result) return
    let active = true
    setPreviewLoading(true)
    api.get(`/api/academic/question-papers/${result.questionPaper.id}/questions`)
      .then((response) => {
        if (active) setPreview(getApiData<{ questions: Question[] }>(response).questions ?? [])
      })
      .catch(() => { if (active) setPreview([]) })
      .finally(() => { if (active) setPreviewLoading(false) })
    return () => { active = false }
  }, [result])

  const matchingExams = exams.filter((exam) => !form.subjectId || exam.subjectId === form.subjectId)

  const validateForm = (): string => {
    if (!file) return 'Select a PDF question paper.'
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') return 'Only PDF question papers are supported.'
    if (file.size > MAX_FILE_BYTES) return `File exceeds the ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB upload limit.`
    if (!form.subjectId || !form.examId) return 'Select both a subject and an exam.'
    if (form.title.trim().length < 2) return 'Title must be at least 2 characters.'
    const marks = Number(form.maxMarks)
    if (!Number.isFinite(marks) || marks <= 0) return 'Maximum marks must be a positive number.'
    return ''
  }

  const goToConfirm = (event: React.FormEvent) => {
    event.preventDefault()
    const message = validateForm()
    if (message) {
      setError(message)
      showError(message)
      return
    }
    setError('')
    setIssues([])
    setMarksInfo(null)
    setStep('confirm')
  }

  const submit = async () => {
    if (!file) return
    setUploading(true)
    setError('')
    setIssues([])
    setMarksInfo(null)
    try {
      const formData = new FormData()
      formData.append('examId', form.examId)
      formData.append('subjectId', form.subjectId)
      formData.append('title', form.title.trim())
      formData.append('maxMarks', form.maxMarks.trim())
      formData.append('includeReferenceAnswers', String(form.includeReferenceAnswers))
      formData.append('file', file)

      const response = await api.post('/api/academic/question-papers/import', formData, {
        timeout: 300000,
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      const payload = getApiData<ImportSuccess>(response)
      setResult(payload)
      setStep('result')
      showSuccess(`Imported ${payload.questionsImported} question(s).`)
      onImported()
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Question paper import failed. Please try again.')
      setError(msg)
      const details = getApiErrorDetails(err)
      if (Array.isArray(details?.issues)) {
        setIssues(details.issues as ValidationIssue[])
      }
      if (details?.expected !== undefined || details?.extracted !== undefined) {
        setMarksInfo({
          expected: details.expected as number | undefined,
          extracted: details.extracted as number | undefined,
        })
      }
      showError(msg)
      setStep('form')
    } finally {
      setUploading(false)
    }
  }

  return (
    <Modal
      title="Import Question Paper PDF"
      description="PDF text and questions are extracted by the AI service and validated before saving."
      onClose={onClose}
      wide
    >
      {error && (
        <div role="alert" className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm space-y-2">
          <div className="flex items-start gap-2"><AlertCircle size={16} className="shrink-0 mt-0.5" /> {error}</div>
          {marksInfo && (
            <p className="text-xs pl-6">
              Expected marks: {marksInfo.expected ?? '—'} · Extracted question marks: {marksInfo.extracted ?? '—'}
            </p>
          )}
          {issues.length > 0 && (
            <ul className="list-disc pl-9 text-xs space-y-0.5">
              {issues.slice(0, 8).map((issue, index) => (
                <li key={index}>Question {issue.index + 1} ({issue.field}): {issue.message}</li>
              ))}
              {issues.length > 8 && <li>…and {issues.length - 8} more issue(s).</li>}
            </ul>
          )}
        </div>
      )}

      {step === 'form' && (
        <form onSubmit={goToConfirm} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="import-subject" className="label-field">Subject</label>
              <select
                id="import-subject"
                className="input-field"
                value={form.subjectId}
                onChange={(e) => setForm((f) => ({ ...f, subjectId: e.target.value, examId: '' }))}
                required
              >
                <option value="">Select subject</option>
                {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="import-exam" className="label-field">Exam</label>
              <select
                id="import-exam"
                className="input-field"
                value={form.examId}
                onChange={(e) => setForm((f) => ({ ...f, examId: e.target.value }))}
                required
              >
                <option value="">Select exam</option>
                {matchingExams.map((exam) => <option key={exam.id} value={exam.id}>{exam.name}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="import-title" className="label-field">Question Paper Title</label>
            <input
              id="import-title"
              className="input-field"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              minLength={2}
              maxLength={180}
              placeholder="e.g. Midterm Mathematics Paper"
              required
            />
          </div>
          <div>
            <label htmlFor="import-marks" className="label-field">Maximum Marks</label>
            <input
              id="import-marks"
              type="number"
              min="0.01"
              step="0.01"
              className="input-field max-w-xs"
              value={form.maxMarks}
              onChange={(e) => setForm((f) => ({ ...f, maxMarks: e.target.value }))}
              required
            />
            <p className="text-xs text-slate-500 mt-1">Extracted question marks must sum exactly to this value.</p>
          </div>
          <div>
            <label htmlFor="import-file" className="label-field">PDF File</label>
            <input
              id="import-file"
              type="file"
              accept=".pdf,application/pdf"
              className="input-field"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              required
            />
            {file && (
              <p className="text-xs text-slate-600 mt-1.5 flex items-center gap-1.5">
                <FileText size={14} className="text-primary-600" />
                {file.name} · {(file.size / 1024 / 1024).toFixed(2)} MB
              </p>
            )}
          </div>
          <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              className="rounded border-slate-300 text-primary-600 focus:ring-primary-500"
              checked={form.includeReferenceAnswers}
              onChange={(e) => setForm((f) => ({ ...f, includeReferenceAnswers: e.target.checked }))}
            />
            Extract reference answers where available
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={!file} className="btn-primary">Review & Continue</button>
          </div>
        </form>
      )}

      {step === 'confirm' && (
        <div className="space-y-4">
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-4">
            <h4 className="text-sm font-semibold text-slate-900 mb-3">Confirm before extracting and saving</h4>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div><dt className="text-xs text-slate-500">Title</dt><dd className="font-medium text-slate-900">{form.title.trim()}</dd></div>
              <div><dt className="text-xs text-slate-500">Maximum Marks</dt><dd className="font-medium text-slate-900">{form.maxMarks}</dd></div>
              <div><dt className="text-xs text-slate-500">Subject</dt><dd className="font-medium text-slate-900">{subjects.find((s) => s.id === form.subjectId)?.name ?? '—'}</dd></div>
              <div><dt className="text-xs text-slate-500">Exam</dt><dd className="font-medium text-slate-900">{exams.find((e) => e.id === form.examId)?.name ?? '—'}</dd></div>
              <div className="sm:col-span-2"><dt className="text-xs text-slate-500">File</dt><dd className="font-medium text-slate-900 break-all">{file?.name}</dd></div>
            </dl>
          </div>
          <p className="text-xs text-slate-500">
            The backend checks for duplicate imports before extraction, validates every question's marks,
            and requires the total to equal the maximum marks. No partial paper is saved if validation fails.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setStep('form')} disabled={uploading} className="btn-secondary">Back</button>
            <button type="button" onClick={submit} disabled={uploading} className="btn-primary">
              {uploading ? <><Loader2 size={16} className="animate-spin" /> Extracting & Saving…</> : 'Confirm & Import'}
            </button>
          </div>
        </div>
      )}

      {step === 'result' && result && (
        <div className="space-y-4">
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-4 flex items-start gap-3">
            <CheckCircle2 size={20} className="text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <h4 className="text-sm font-semibold text-emerald-900">Question paper imported</h4>
              <p className="text-sm text-emerald-800 mt-1">
                {result.questionsImported} question(s) · {result.totalQuestionMarks} / {result.questionPaper.maxMarks} marks
              </p>
            </div>
          </div>
          {(result.warnings.referenceAnswersMissing > 0 || result.warnings.skippedDuplicates > 0) && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800">
              {result.warnings.referenceAnswersMissing > 0 && <p>{result.warnings.referenceAnswersMissing} question(s) have no reference answer.</p>}
              {result.warnings.skippedDuplicates > 0 && <p>{result.warnings.skippedDuplicates} duplicate or invalid extracted question(s) were skipped.</p>}
            </div>
          )}
          <div>
            <h4 className="text-sm font-semibold text-slate-900 mb-2">Extracted Question Preview</h4>
            {previewLoading ? (
              <p className="text-xs text-slate-500">Loading extracted questions…</p>
            ) : preview.length === 0 ? (
              <p className="text-xs text-slate-500">No extracted questions available.</p>
            ) : (
              <ol className="space-y-2 max-h-56 overflow-y-auto">
                {preview.slice(0, 5).map((question, index) => (
                  <li key={question.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                    <div className="flex justify-between gap-2 mb-1">
                      <span className="font-semibold text-primary-700">Q{question.order || index + 1}</span>
                      <span className="text-slate-500">{question.marks} marks</span>
                    </div>
                    <p className="text-slate-700 line-clamp-2">{question.text}</p>
                  </li>
                ))}
                {preview.length > 5 && <li className="text-xs text-slate-500">…and {preview.length - 5} more question(s).</li>}
              </ol>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="btn-secondary">Close</button>
            <Link to={`${basePath}/question-papers/${result.questionPaper.id}`} onClick={onClose} className="btn-primary">
              View All Extracted Questions
            </Link>
          </div>
        </div>
      )}
    </Modal>
  )
}
