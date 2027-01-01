import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { api, getApiData, getApiErrorMessage } from '../../services/api'
import { useToast } from '../../context/ToastContext'
import { FileText, Plus, Loader2, ChevronRight, Trash2 } from 'lucide-react'

interface QuestionPaper {
  id: string
  subjectId: string
  examId: string
  title: string
  maxMarks: number
  status: 'draft' | 'published'
  createdAt: string
}

export default function QuestionPapers() {
  const { showSuccess, showError } = useToast()
  const [papers, setPapers] = useState<QuestionPaper[]>([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [modalError, setModalError] = useState('')
  const [form, setForm] = useState({
    examId: '',
    subjectId: '',
    title: '',
    maxMarks: '100',
  })
  const [file, setFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [subjects, setSubjects] = useState<Array<{ id: string; name: string }>>([])
  const [exams, setExams] = useState<Array<{ id: string; name: string; subjectId: string }>>([])

  useEffect(() => {
    loadPapers()
    Promise.all([api.get('/api/academic/subjects'), api.get('/api/academic/exams')]).then(([sRes, eRes]) => {
      setSubjects(getApiData<{ subjects: Array<{ id: string; name: string }> }>(sRes).subjects ?? [])
      setExams(getApiData<{ exams: Array<{ id: string; name: string; subjectId: string }> }>(eRes).exams ?? [])
    }).catch(() => {
      setSubjects([])
      setExams([])
    })
  }, [])

  const loadPapers = async () => {
    try {
      const res = await api.get('/api/academic/question-papers')
      const payload = getApiData<{ questionPapers: QuestionPaper[] }>(res)
      setPapers(payload.questionPapers ?? [])
    } catch (err: any) {
      setPapers([])
      showError(getApiErrorMessage(err, 'Failed to load question papers. Please refresh or check connection.'))
    } finally {
      setLoading(false)
    }
  }

  const deletePaper = async (e: React.MouseEvent, id: string) => {
    e.preventDefault()
    if (!window.confirm('Are you sure you want to delete this question paper?')) return
    try {
      await api.delete(`/api/academic/question-papers/${id}`)
      showSuccess('Question paper deleted successfully.')
      loadPapers()
    } catch (err: any) {
      showError(getApiErrorMessage(err, 'Failed to delete question paper'))
    }
  }

  const createPaper = async (e: React.FormEvent) => {
    e.preventDefault()
    setModalError('')
    if (!file) {
      const msg = 'Please upload a PDF or image of the question paper.'
      setModalError(msg)
      showError(msg)
      return
    }
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('examId', form.examId)
      fd.append('subjectId', form.subjectId)
      fd.append('title', form.title)
      fd.append('maxMarks', form.maxMarks)
      fd.append('includeReferenceAnswers', 'true')
      fd.append('file', file)

      await api.post('/api/academic/question-papers/import', fd, {
        timeout: 180000,
        headers: { 'Content-Type': 'multipart/form-data' },
      })

      setShowModal(false)
      setForm({ examId: '', subjectId: '', title: '', maxMarks: '100' })
      setFile(null)
      showSuccess('Question paper uploaded and processed successfully!')
      loadPapers()
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Failed to process and create question paper')
      setModalError(msg)
      showError(msg)
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Question Papers</h1>
          <p className="text-slate-500 mt-1">Manage your exam papers</p>
        </div>
        <button onClick={() => { setModalError(''); setShowModal(true); }} className="btn-primary flex items-center gap-2">
          <Plus size={18} />
          New Paper
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 size={40} className="animate-spin text-primary-600" />
        </div>
      ) : (
        <div className="grid gap-4">
          {papers.map((p) => (
            <Link
              key={p.id}
              to={`/teacher/question-papers/${p.id}`}
              className="card flex items-center justify-between hover:border-primary-500 hover:shadow-md transition-all group"
            >
              <div className="flex items-center gap-4">
                <div className="p-3 rounded-lg bg-indigo-50 text-indigo-600">
                  <FileText size={24} />
                </div>
                <div>
                  <h3 className="font-display font-semibold text-slate-800 group-hover:text-primary-600 transition">
                    {p.title}
                  </h3>
                  <p className="text-slate-500 text-sm mt-0.5">
                    {p.status} • {p.maxMarks} marks
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={(e) => deletePaper(e, p.id)}
                  className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition"
                  title="Delete Question Paper"
                >
                  <Trash2 size={18} />
                </button>
                <ChevronRight size={18} className="text-slate-400 group-hover:text-primary-600 transition" />
              </div>
            </Link>
          ))}
          {papers.length === 0 && (
            <div className="card text-center py-12 text-slate-500">
              <FileText size={48} className="mx-auto mb-4 opacity-30 text-slate-400" />
              <p>No question papers yet. Create one to get started.</p>
            </div>
          )}
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="card w-full max-w-md shadow-2xl animate-in fade-in zoom-in-95 duration-150">
            <h3 className="font-display text-lg font-bold text-slate-900 mb-4">Create Question Paper</h3>
            {modalError && (
              <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
                {modalError}
              </div>
            )}
            <form onSubmit={createPaper} className="space-y-4">
              <div>
                <label className="block text-sm text-slate-650 font-medium mb-1.5">Subject</label>
                <select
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
                <label className="block text-sm text-slate-655 font-medium mb-1.5">Exam</label>
                <select
                  className="input-field"
                  value={form.examId}
                  onChange={(e) => setForm((f) => ({ ...f, examId: e.target.value }))}
                  required
                >
                  <option value="">Select exam</option>
                  {exams.filter((exam) => !form.subjectId || exam.subjectId === form.subjectId).map((exam) => (
                    <option key={exam.id} value={exam.id}>{exam.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm text-slate-655 font-medium mb-1.5">Title</label>
                <input
                  className="input-field"
                  value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                  required
                />
              </div>
              <div>
                <label className="block text-sm text-slate-655 font-medium mb-1.5">Maximum Marks</label>
                <input
                  type="number"
                  min="0.01"
                  className="input-field"
                  value={form.maxMarks}
                  onChange={(e) => setForm((f) => ({ ...f, maxMarks: e.target.value }))}
                  required
                />
              </div>
              <div>
                <label className="block text-sm text-slate-655 font-medium mb-1.5">
                  Upload Question Paper PDF
                </label>
                <div className="flex items-center justify-center w-full">
                  <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-slate-200 border-dashed rounded-lg cursor-pointer bg-slate-50 hover:bg-slate-100/50 transition">
                    <div className="flex flex-col items-center justify-center pt-5 pb-6">
                      <FileText className="w-8 h-8 mb-2 text-slate-400" />
                      <p className="mb-1 text-sm text-slate-600">
                        <span className="font-semibold text-primary-600">Click to upload</span> or drag and drop
                      </p>
                      <p className="text-xs text-slate-400">
                        PDF, PNG, JPG (Required reference file)
                      </p>
                      {file && (
                        <p className="mt-2 text-sm font-semibold text-green-600">
                          Selected: {file.name}
                        </p>
                      )}
                    </div>
                    <input
                      type="file"
                      className="hidden"
                      accept=".pdf,.png,.jpg,.jpeg"
                      onChange={(e) => setFile(e.target.files?.[0] || null)}
                    />
                  </label>
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button type="submit" disabled={uploading || !file} className="btn-primary flex-1">
                  {uploading ? (
                    <span className="flex items-center justify-center gap-2">
                      <Loader2 size={18} className="animate-spin" />
                      Parsing with AI...
                    </span>
                  ) : (
                    'Run AI Extraction'
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="btn-secondary flex-1"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
