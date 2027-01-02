import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, getApiData, getApiErrorMessage } from '../../services/api'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { formatDate } from '../../lib/format'
import type { Exam, QuestionPaper, Subject } from '../../lib/types'
import { FileText, Plus, Trash2, Upload } from 'lucide-react'
import { ConfirmDialog, EmptyState, ErrorState, LoadingBlock, PageHeader, SearchInput, StatusBadge } from '../../components/ui'
import PaperImportModal from '../../components/academic/PaperImportModal'

export default function QuestionPapers() {
  const { user } = useAuth()
  const { showSuccess, showError } = useToast()
  const base = user?.role === 'institution_admin' ? '/admin' : '/teacher'
  const [papers, setPapers] = useState<QuestionPaper[]>([])
  const [subjects, setSubjects] = useState<Subject[]>([])
  const [exams, setExams] = useState<Exam[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [showImport, setShowImport] = useState(false)
  const [deleting, setDeleting] = useState<QuestionPaper | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [paperRes, subjectRes, examRes] = await Promise.all([
        api.get('/api/academic/question-papers'),
        api.get('/api/academic/subjects'),
        api.get('/api/academic/exams'),
      ])
      setPapers(getApiData<{ questionPapers: QuestionPaper[] }>(paperRes).questionPapers ?? [])
      setSubjects(getApiData<{ subjects: Subject[] }>(subjectRes).subjects ?? [])
      setExams(getApiData<{ exams: Exam[] }>(examRes).exams ?? [])
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Failed to load question papers.')
      setError(msg)
      showError(msg)
    } finally {
      setLoading(false)
    }
  }, [showError])

  useEffect(() => { load() }, [load])

  const canDelete = (paper: QuestionPaper) =>
    user?.role === 'institution_admin' || (paper.createdBy === user?.id && paper.status === 'draft')

  const confirmDelete = async () => {
    if (!deleting) return
    setBusy(true)
    try {
      await api.delete(`/api/academic/question-papers/${deleting.id}`)
      showSuccess('Question paper deleted.')
      setDeleting(null)
      await load()
    } catch (err: any) {
      showError(getApiErrorMessage(err, 'Failed to delete question paper.'))
    } finally {
      setBusy(false)
    }
  }

  const filtered = papers.filter((paper) =>
    `${paper.title} ${subjects.find((s) => s.id === paper.subjectId)?.name ?? ''} ${exams.find((e) => e.id === paper.examId)?.name ?? ''}`
      .toLowerCase().includes(search.toLowerCase()))

  return (
    <div className="space-y-6">
      <PageHeader
        title="Question Papers"
        description="Import PDF question papers and review extracted questions and marks"
        actions={
          <button type="button" onClick={() => setShowImport(true)} className="btn-primary">
            <Upload size={17} /> Import PDF
          </button>
        }
      />

      <div className="card">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
          <SearchInput value={search} onChange={setSearch} placeholder="Search papers…" />
          <span className="text-xs text-slate-500">{filtered.length} of {papers.length} papers</span>
        </div>

        {loading ? <LoadingBlock label="Loading question papers…" /> : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<FileText size={36} />}
            title={search ? 'No matching papers' : 'No question papers yet'}
            description="Import a PDF question paper to extract its questions and marks."
            action={!search ? <button type="button" onClick={() => setShowImport(true)} className="btn-primary"><Plus size={16} /> Import PDF</button> : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-slate-200">
                <tr>
                  <th className="table-header">Title</th>
                  <th className="table-header">Exam</th>
                  <th className="table-header">Status</th>
                  <th className="table-header">Questions</th>
                  <th className="table-header">Marks</th>
                  <th className="table-header">Created</th>
                  <th className="table-header text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((paper) => (
                  <tr key={paper.id} className="hover:bg-slate-50/60">
                    <td className="table-cell font-medium text-slate-900">
                      <Link to={`${base}/question-papers/${paper.id}`} className="hover:text-primary-600">
                        {paper.title}
                      </Link>
                    </td>
                    <td className="table-cell">{exams.find((e) => e.id === paper.examId)?.name ?? '—'}</td>
                    <td className="table-cell"><StatusBadge status={paper.status} /></td>
                    <td className="table-cell tabular-nums">{paper.questionCount}</td>
                    <td className="table-cell tabular-nums">{paper.totalQuestionMarks} / {paper.maxMarks}</td>
                    <td className="table-cell">{formatDate(paper.createdAt)}</td>
                    <td className="table-cell text-right whitespace-nowrap">
                      <Link to={`${base}/question-papers/${paper.id}`} className="text-xs font-medium text-primary-600 hover:text-primary-700 mr-3">
                        View
                      </Link>
                      {canDelete(paper) && (
                        <button
                          type="button"
                          onClick={() => setDeleting(paper)}
                          className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                          title="Delete question paper"
                          aria-label={`Delete ${paper.title}`}
                        >
                          <Trash2 size={16} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showImport && (
        <PaperImportModal
          subjects={subjects}
          exams={exams}
          onClose={() => setShowImport(false)}
          onImported={load}
          basePath={base}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete Question Paper"
          message={`Delete "${deleting.title}" and its extracted questions? This action cannot be undone.`}
          confirmLabel="Delete"
          danger
          busy={busy}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        />
      )}
    </div>
  )
}
