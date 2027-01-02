import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, getApiData, getApiErrorMessage } from '../../services/api'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { formatDate, formatNumber } from '../../lib/format'
import type { AnswerSheet, EvaluationJob, EvaluationResult, QuestionPaper, SubmissionStatus } from '../../lib/types'
import { ClipboardList, Loader2, Pencil, RefreshCw, Trash2, Upload } from 'lucide-react'
import { ConfirmDialog, EmptyState, ErrorState, LoadingBlock, Modal, PageHeader, StatusBadge } from '../../components/ui'

const ALLOWED_EXTENSIONS = /\.(pdf|jpe?g|png)$/i
const MAX_FILE_BYTES = 10 * 1024 * 1024
const POLL_INTERVAL_MS = 5000

export default function AnswerSheets() {
  const { user } = useAuth()
  const { showSuccess, showError } = useToast()
  const base = user?.role === 'institution_admin' ? '/admin' : '/teacher'
  const [searchParams] = useSearchParams()
  const [paperId, setPaperId] = useState(searchParams.get('paper') ?? '')
  const [statusFilter, setStatusFilter] = useState<SubmissionStatus | ''>('')
  const [papers, setPapers] = useState<QuestionPaper[]>([])
  const [sheets, setSheets] = useState<AnswerSheet[]>([])
  const [jobs, setJobs] = useState<EvaluationJob[]>([])
  const [results, setResults] = useState<EvaluationResult[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<number | null>(null)
  const [uploadError, setUploadError] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [studentName, setStudentName] = useState('')
  const [studentRoll, setStudentRoll] = useState('')
  const [busySheetId, setBusySheetId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<AnswerSheet | null>(null)
  const [editing, setEditing] = useState<AnswerSheet | null>(null)
  const [editForm, setEditForm] = useState({ studentName: '', studentRoll: '' })

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    setError('')
    try {
      const sheetParams: Record<string, string> = {}
      if (paperId) sheetParams.questionPaperId = paperId
      if (statusFilter) sheetParams.submissionStatus = statusFilter
      const jobParams: Record<string, string> = {}
      if (paperId) jobParams.questionPaperId = paperId
      const resultParams: Record<string, string> = {}
      if (paperId) resultParams.questionPaperId = paperId

      const [sheetRes, jobRes, resultRes] = await Promise.all([
        api.get('/api/answer-sheets', { params: sheetParams }),
        api.get('/api/evaluations/jobs', { params: jobParams }),
        api.get('/api/evaluations/results', { params: resultParams }),
      ])
      setSheets(getApiData<{ answerSheets: AnswerSheet[] }>(sheetRes).answerSheets ?? [])
      setJobs(getApiData<{ jobs: EvaluationJob[] }>(jobRes).jobs ?? [])
      setResults(getApiData<{ results: EvaluationResult[] }>(resultRes).results ?? [])
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Failed to load answer sheets.')
      setError(msg)
      if (!silent) showError(msg)
    } finally {
      if (!silent) setLoading(false)
    }
  }, [paperId, statusFilter, showError])

  useEffect(() => {
    api.get('/api/academic/question-papers')
      .then((res) => {
        const items = getApiData<{ questionPapers: QuestionPaper[] }>(res).questionPapers ?? []
        setPapers(items)
        if (!paperId && items.length) setPaperId(items[0].id)
      })
      .catch((err: any) => showError(getApiErrorMessage(err, 'Failed to load question papers.')))
  }, [showError, paperId])

  useEffect(() => { load() }, [load])

  const hasActiveWork = useMemo(() =>
    sheets.some((s) => s.submissionStatus === 'uploaded' || s.submissionStatus === 'processing')
      || jobs.some((j) => j.status === 'pending' || j.status === 'processing'),
    [sheets, jobs])

  useEffect(() => {
    if (!hasActiveWork) return
    const timer = window.setInterval(() => { load(true) }, POLL_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [hasActiveWork, load])

  const submitEvaluation = async (answerSheetId: string) => {
    const response = await api.post('/api/evaluations', { answerSheetId })
    const payload = getApiData<{ reused: boolean }>(response)
    return payload.reused
  }

  const handleUpload = async (event: React.FormEvent) => {
    event.preventDefault()
    setUploadError('')
    const paper = papers.find((item) => item.id === paperId)
    if (!paper) {
      const msg = 'Select a question paper before uploading.'
      setUploadError(msg)
      showError(msg)
      return
    }
    if (!file) {
      const msg = 'Select an answer sheet file (PDF, JPG, or PNG).'
      setUploadError(msg)
      showError(msg)
      return
    }
    if (!ALLOWED_EXTENSIONS.test(file.name)) {
      const msg = 'Only PDF, JPG, and PNG answer sheets are supported.'
      setUploadError(msg)
      showError(msg)
      return
    }
    if (file.size > MAX_FILE_BYTES) {
      const msg = 'File exceeds the 10 MB upload limit.'
      setUploadError(msg)
      showError(msg)
      return
    }
    if (!studentName.trim()) {
      const msg = 'Enter the student name.'
      setUploadError(msg)
      showError(msg)
      return
    }

    setUploading(true)
    setUploadProgress(0)
    try {
      const formData = new FormData()
      formData.append('examId', paper.examId)
      formData.append('questionPaperId', paper.id)
      formData.append('studentName', studentName.trim())
      if (studentRoll.trim()) formData.append('studentRoll', studentRoll.trim())
      formData.append('file', file)

      const uploadRes = await api.post('/api/answer-sheets', formData, {
        timeout: 180000,
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (progressEvent) => {
          if (progressEvent.total) {
            setUploadProgress(Math.round((progressEvent.loaded / progressEvent.total) * 100))
          }
        },
      })
      const { answerSheet } = getApiData<{ answerSheet: AnswerSheet }>(uploadRes)
      setFile(null)
      setStudentName('')
      setStudentRoll('')
      setUploadProgress(null)
      try {
        await submitEvaluation(answerSheet.id)
        showSuccess('Answer sheet uploaded and evaluation started.')
      } catch (evalErr: any) {
        const status = evalErr?.response?.status
        if (status === 409) {
          showError(`Uploaded, but evaluation was not started: ${getApiErrorMessage(evalErr, 'Evaluation conflict.')}`)
        } else {
          showError(`Uploaded, but starting evaluation failed: ${getApiErrorMessage(evalErr, 'Please start evaluation from the table.')}`)
        }
      }
      await load()
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Upload failed.')
      setUploadError(msg)
      showError(msg)
    } finally {
      setUploading(false)
      setUploadProgress(null)
    }
  }

  const startEvaluation = async (sheet: AnswerSheet) => {
    setBusySheetId(sheet.id)
    try {
      await submitEvaluation(sheet.id)
      showSuccess('Evaluation job submitted.')
      await load(true)
    } catch (err: any) {
      showError(getApiErrorMessage(err, 'Failed to start evaluation.'))
    } finally {
      setBusySheetId(null)
    }
  }

  const confirmDelete = async () => {
    if (!deleting) return
    setBusySheetId(deleting.id)
    try {
      const response = await api.delete(`/api/answer-sheets/${deleting.id}`)
      const payload = getApiData<{ storageDeleted: boolean }>(response)
      showSuccess(payload.storageDeleted === false
        ? 'Answer sheet and evaluation records deleted, but cloud storage cleanup failed.'
        : 'Answer sheet deleted.')
      setDeleting(null)
      await load()
    } catch (err: any) {
      showError(getApiErrorMessage(err, 'Failed to delete answer sheet.'))
    } finally {
      setBusySheetId(null)
    }
  }

  const saveEdit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!editing) return
    setBusySheetId(editing.id)
    try {
      await api.patch(`/api/answer-sheets/${editing.id}`, {
        studentName: editForm.studentName.trim(),
        studentRoll: editForm.studentRoll.trim() || null,
      })
      showSuccess('Student details updated.')
      setEditing(null)
      await load()
    } catch (err: any) {
      showError(getApiErrorMessage(err, 'Failed to update student details.'))
    } finally {
      setBusySheetId(null)
    }
  }

  const latestJob = (sheetId: string) => jobs.find((j) => j.answerSheetId === sheetId)
  const sheetResult = (sheetId: string) => results.find((r) => r.answerSheetId === sheetId)

  const canStartEvaluation = (sheet: AnswerSheet) => {
    const job = latestJob(sheet.id)
    return sheet.submissionStatus !== 'failed' && (!job || job.status === 'failed') && !sheetResult(sheet.id)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Answer Sheets"
        description="Upload student answer sheets, track evaluation status, and review awarded marks"
      />

      <div className="card space-y-4">
        <form onSubmit={handleUpload} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="sheet-paper" className="label-field">Question Paper</label>
              <select id="sheet-paper" className="input-field" value={paperId} onChange={(e) => setPaperId(e.target.value)} required>
                <option value="">Select paper</option>
                {papers.map((paper) => <option key={paper.id} value={paper.id}>{paper.title}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="sheet-name" className="label-field">Student Name</label>
              <input
                id="sheet-name"
                className="input-field"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                minLength={1}
                maxLength={160}
                placeholder="Student full name"
                required
              />
            </div>
            <div>
              <label htmlFor="sheet-roll" className="label-field">Roll Number (optional)</label>
              <input
                id="sheet-roll"
                className="input-field"
                value={studentRoll}
                onChange={(e) => setStudentRoll(e.target.value)}
                maxLength={64}
                placeholder="Used for duplicate checks"
              />
            </div>
            <div>
              <label htmlFor="sheet-file" className="label-field">Answer Sheet File</label>
              <input
                id="sheet-file"
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                className="input-field"
                onChange={(e) => {
                  const picked = e.target.files?.[0] ?? null
                  setFile(picked)
                  if (picked && !studentName) setStudentName(picked.name.replace(/\.[^.]+$/, ''))
                }}
                required
              />
            </div>
          </div>
          {uploadError && <div role="alert" className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">{uploadError}</div>}
          {uploading && uploadProgress !== null && (
            <div>
              <p className="text-xs text-slate-600 mb-1">Uploading… {uploadProgress}%</p>
              <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                <div className="h-full bg-primary-600 transition-all" style={{ width: `${uploadProgress}%` }} />
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={uploading || !paperId} className="btn-primary">
              {uploading ? <><Loader2 size={16} className="animate-spin" /> Uploading…</> : <><Upload size={16} /> Upload & Evaluate</>}
            </button>
            <span className="text-xs text-slate-500">PDF, JPG, or PNG · up to 10 MB. Each upload creates one submission and one evaluation job.</span>
          </div>
        </form>
      </div>

      <div className="card">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-display text-base font-semibold text-slate-900">Uploaded Sheets</h2>
            <select
              className="input-field sm:w-48"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as SubmissionStatus | '')}
              aria-label="Filter by submission status"
            >
              <option value="">All statuses</option>
              <option value="uploaded">Uploaded</option>
              <option value="processing">Processing</option>
              <option value="processed">Processed</option>
              <option value="failed">Failed</option>
            </select>
          </div>
          <button type="button" onClick={() => load()} className="btn-secondary px-3 py-1.5 text-xs">
            <RefreshCw size={14} /> Refresh
          </button>
        </div>

        {loading ? <LoadingBlock label="Loading answer sheets…" /> : error ? (
          <ErrorState message={error} onRetry={() => load()} />
        ) : sheets.length === 0 ? (
          <EmptyState
            icon={<ClipboardList size={36} />}
            title={paperId || statusFilter ? 'No matching answer sheets' : 'No answer sheets yet'}
            description="Upload an answer sheet above to start evaluation."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-slate-200">
                <tr>
                  <th className="table-header">Student</th>
                  <th className="table-header">Roll</th>
                  <th className="table-header">Uploaded</th>
                  <th className="table-header">Upload Status</th>
                  <th className="table-header">Evaluation</th>
                  <th className="table-header">Marks</th>
                  <th className="table-header text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sheets.map((sheet) => {
                  const job = latestJob(sheet.id)
                  const result = sheetResult(sheet.id)
                  return (
                    <tr key={sheet.id} className="hover:bg-slate-50/60">
                      <td className="table-cell font-medium text-slate-900">{sheet.studentName}</td>
                      <td className="table-cell">{sheet.studentRoll ?? '—'}</td>
                      <td className="table-cell">{formatDate(sheet.createdAt)}</td>
                      <td className="table-cell">
                        <StatusBadge status={sheet.submissionStatus} />
                        {sheet.processingError && <p className="text-xs text-rose-600 mt-1 max-w-xs truncate" title={sheet.processingError}>{sheet.processingError}</p>}
                      </td>
                      <td className="table-cell">
                        {job ? (
                          <div>
                            <StatusBadge status={job.status} />
                            {job.lastErrorMessage && <p className="text-xs text-rose-600 mt-1 max-w-xs truncate" title={job.lastErrorMessage}>{job.lastErrorMessage}</p>}
                            {job.attemptCount > 1 && <p className="text-xs text-slate-500 mt-0.5">Attempts: {job.attemptCount}/{job.maxAttempts}</p>}
                          </div>
                        ) : <span className="text-xs text-slate-400">Not started</span>}
                      </td>
                      <td className="table-cell tabular-nums font-medium text-slate-900">
                        {result ? `${formatNumber(result.totalMarksObtained, 2)} / ${formatNumber(result.maxTotalMarks, 2)}` : '—'}
                      </td>
                      <td className="table-cell text-right whitespace-nowrap">
                        {result && (
                          <Link to={`${base}/results?result=${result.id}`} className="text-xs font-medium text-primary-600 hover:text-primary-700 mr-3">
                            Results
                          </Link>
                        )}
                        {canStartEvaluation(sheet) && (
                          <button
                            type="button"
                            disabled={busySheetId === sheet.id}
                            onClick={() => startEvaluation(sheet)}
                            className="text-xs font-medium text-primary-600 hover:text-primary-700 mr-3 disabled:opacity-50"
                          >
                            {job?.status === 'failed' ? 'Retry evaluation' : 'Start evaluation'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(sheet)
                            setEditForm({ studentName: sheet.studentName, studentRoll: sheet.studentRoll ?? '' })
                          }}
                          className="p-1.5 rounded text-slate-400 hover:text-primary-600 hover:bg-primary-50"
                          aria-label={`Edit ${sheet.studentName}`}
                          title="Edit student details"
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          disabled={busySheetId === sheet.id}
                          onClick={() => setDeleting(sheet)}
                          className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                          aria-label={`Delete ${sheet.studentName}`}
                          title="Delete answer sheet"
                        >
                          <Trash2 size={15} />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <Modal title="Edit Student Details" onClose={() => setEditing(null)}>
          <form onSubmit={saveEdit} className="space-y-4">
            <div>
              <label htmlFor="edit-student-name" className="label-field">Student Name</label>
              <input id="edit-student-name" className="input-field" value={editForm.studentName} onChange={(e) => setEditForm((f) => ({ ...f, studentName: e.target.value }))} minLength={1} maxLength={160} required />
            </div>
            <div>
              <label htmlFor="edit-student-roll" className="label-field">Roll Number</label>
              <input id="edit-student-roll" className="input-field" value={editForm.studentRoll} onChange={(e) => setEditForm((f) => ({ ...f, studentRoll: e.target.value }))} maxLength={64} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditing(null)} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={busySheetId === editing.id} className="btn-primary">Save Changes</button>
            </div>
          </form>
        </Modal>
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete Answer Sheet"
          message={`Delete ${deleting.studentName}'s answer sheet and its evaluation records? Sheets with an active evaluation job cannot be deleted.`}
          confirmLabel="Delete"
          danger
          busy={busySheetId === deleting.id}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        />
      )}
    </div>
  )
}
