import { useState, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api, getApiData, getApiErrorMessage } from '../../services/api'
import { useToast } from '../../context/ToastContext'
import {
  Upload,
  Loader2,
  X,
} from 'lucide-react'

interface QuestionPaper {
  id: string
  title: string
  subjectId: string
  examId: string
  maxMarks: number
}

interface AnswerSheet {
  id: string
  studentName: string
  studentRoll: string | null
  submissionStatus: 'uploaded' | 'processing' | 'processed' | 'failed'
  createdAt: string
}

export default function AnswerSheets() {
  const { showSuccess, showError } = useToast()
  const [searchParams] = useSearchParams()
  const paperId = searchParams.get('paper')
  const [papers, setPapers] = useState<QuestionPaper[]>([])
  const [sheets, setSheets] = useState<AnswerSheet[]>([])
  const [selectedPaper, setSelectedPaper] = useState<string | null>(paperId || null)
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const [dragActive, setDragActive] = useState(false)
  const [files, setFiles] = useState<File[]>([])

  useEffect(() => {
    loadPapers()
  }, [])

  useEffect(() => {
    if (selectedPaper) loadSheets(selectedPaper)
  }, [selectedPaper])

  useEffect(() => {
    if (paperId) setSelectedPaper(paperId)
  }, [paperId])

  const loadPapers = async () => {
    try {
      const res = await api.get('/api/academic/question-papers')
      const payload = getApiData<{ questionPapers: QuestionPaper[] }>(res)
      setPapers(payload.questionPapers ?? [])
      if (!selectedPaper && payload.questionPapers?.length) setSelectedPaper(payload.questionPapers[0].id)
    } catch (err: any) {
      setPapers([])
      showError(getApiErrorMessage(err, 'Failed to load question papers. Please try again.'))
    } finally {
      setLoading(false)
    }
  }

  const loadSheets = async (id: string) => {
    try {
      const res = await api.get('/api/answer-sheets', { params: { questionPaperId: id } })
      const payload = getApiData<{ answerSheets: AnswerSheet[] }>(res)
      setSheets(payload.answerSheets ?? [])
    } catch (err: any) {
      setSheets([])
      showError(getApiErrorMessage(err, 'Failed to load answer sheets.'))
    }
  }

  const handleUpload = async () => {
    setUploadError('')
    if (!selectedPaper) {
      const msg = 'Please select a question paper before uploading answer sheets.'
      setUploadError(msg)
      showError(msg)
      return
    }
    if (files.length === 0) {
      const msg = 'Please choose at least one answer sheet file to upload.'
      setUploadError(msg)
      showError(msg)
      return
    }
    setUploading(true)
    try {
      const paper = papers.find((item) => item.id === selectedPaper)
      if (!paper) throw new Error('Selected question paper is no longer available')
      for (const file of files) {
        const fd = new FormData()
        fd.append('examId', paper.examId)
        fd.append('questionPaperId', paper.id)
        fd.append('studentName', file.name.replace(/\.[^.]+$/, '') || 'Student')
        fd.append('file', file)
        const uploadRes = await api.post('/api/answer-sheets', fd, {
          timeout: 180000,
          headers: { 'Content-Type': 'multipart/form-data' },
        })
        const uploadPayload = getApiData<{ answerSheet: AnswerSheet }>(uploadRes)
        await api.post('/api/evaluations', {
          answerSheetId: uploadPayload.answerSheet.id,
        })
      }
      setFiles([])
      showSuccess('Answer sheets uploaded and evaluation jobs submitted.')
      loadSheets(selectedPaper)
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Upload or evaluation submission failed. Please try again.')
      setUploadError(msg)
      showError(msg)
    } finally {
      setUploading(false)
    }
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDragActive(false)
    const allFiles = Array.from(e.dataTransfer.files)
    const validFiles = allFiles.filter((file) =>
      /\.(pdf|jpg|jpeg|png|zip)$/i.test(file.name)
    )
    if (validFiles.length < allFiles.length) {
      showError('Unsupported file type skipped. Only PDF, JPG, PNG, and ZIP are accepted.')
    }
    setFiles((prev) => [...prev, ...validFiles])
  }

  const removeFile = (i: number) => {
    setFiles((prev) => prev.filter((_, idx) => idx !== i))
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">Answer Sheets</h1>
        <p className="text-slate-500 mt-1">Upload and evaluate student answer sheets</p>
      </div>

      <div className="card">
        <label className="block text-sm font-semibold text-slate-700 mb-2">Select Question Paper</label>
        <select
          value={selectedPaper ?? ''}
          onChange={(e) => setSelectedPaper(e.target.value ? e.target.value : null)}
          className="input-field max-w-md"
        >
          <option value="">-- Select --</option>
          {papers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title} ({p.maxMarks} marks)
            </option>
          ))}
        </select>
        {!loading && papers.length === 0 && (
          <p className="text-slate-500 text-sm mt-3">
            No question papers created. Create one before uploading answer sheets.
          </p>
        )}
      </div>

      {selectedPaper && (
        <>
          <div
            onDragOver={(e) => {
              e.preventDefault()
              setDragActive(true)
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`card border-2 border-dashed transition-all ${
              dragActive ? 'border-primary-500 bg-primary-50/50' : 'border-slate-300 bg-white'
            }`}
          >
            <div className="flex items-center gap-4 mb-4">
              <Upload size={24} className="text-primary-600" />
              <div>
                <h3 className="font-display font-semibold text-slate-900">Upload Answer Sheets</h3>
                <p className="text-slate-500 text-sm">Drag & drop or click. PDF, JPG, PNG, ZIP</p>
              </div>
            </div>
            {uploadError && (
              <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
                {uploadError}
              </div>
            )}
            <input
              type="file"
              multiple
              accept=".pdf,.jpg,.jpeg,.png,.zip"
              onChange={(e) => setFiles((prev) => [...prev, ...Array.from(e.target.files || [])])}
              className="hidden"
              id="file-upload"
            />
            <label
              htmlFor="file-upload"
              className="btn-secondary cursor-pointer inline-block"
            >
              Choose Files
            </label>
            {files.length > 0 && (
              <div className="mt-4 space-y-2">
                {files.map((f, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between p-2.5 rounded bg-slate-50 border border-slate-200"
                  >
                    <span className="text-slate-700 text-sm truncate font-medium">{f.name}</span>
                    <button onClick={() => removeFile(i)} className="text-red-500 hover:text-red-750">
                      <X size={16} />
                    </button>
                  </div>
                ))}
                <button
                  onClick={handleUpload}
                  disabled={uploading}
                  className="btn-primary mt-2 flex items-center gap-2"
                >
                  {uploading ? (
                    <span className="flex items-center gap-2">
                      <Loader2 size={18} className="animate-spin" />
                      Evaluating with AI...
                    </span>
                  ) : 'Upload & Evaluate'}
                </button>
              </div>
            )}
          </div>

          <div className="card">
            <h3 className="font-display font-bold text-slate-900 mb-4">Uploaded Sheets</h3>
            {loading ? (
              <Loader2 size={32} className="animate-spin text-primary-600 mx-auto" />
            ) : (
              <div className="overflow-x-auto border border-slate-100 rounded-lg">
                <table className="w-full">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200">
                      <th className="text-left py-3 px-4 text-slate-500 font-semibold text-sm">Student</th>
                      <th className="text-left py-3 px-4 text-slate-500 font-semibold text-sm">Date</th>
                      <th className="text-left py-3 px-4 text-slate-500 font-semibold text-sm">Marks Obtained</th>
                      <th className="text-left py-3 px-4 text-slate-500 font-semibold text-sm">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sheets.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-slate-400">No evaluated sheets yet. Upload answer sheets above.</td>
                      </tr>
                    ) : sheets.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/50 transition">
                        <td className="py-3 px-4 text-slate-800 font-semibold">{s.studentName}</td>
                        <td className="py-3 px-4 text-slate-500 text-sm">
                          {new Date(s.createdAt).toLocaleDateString()}
                        </td>
                        <td className="py-3 px-4 text-slate-600 font-semibold">
                          {s.submissionStatus}
                        </td>
                        <td className="py-3 px-4">
                            <a
                              href={`/teacher/results?sheet=${String(s.id)}`}
                              className="text-primary-600 hover:text-primary-750 text-sm font-semibold"
                            >
                              View Insights
                            </a>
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
