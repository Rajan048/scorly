import { useCallback, useEffect, useState } from 'react'
import { api, getApiData, getApiErrorMessage } from '../../services/api'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { CalendarDays, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { dateInputToIso, formatDate, toDateInputValue } from '../../lib/format'
import type { Exam, ExamStatus, Subject } from '../../lib/types'
import { ConfirmDialog, EmptyState, ErrorState, LoadingBlock, Modal, PageHeader, SearchInput, StatusBadge } from '../ui'

const EXAM_STATUSES: ExamStatus[] = ['draft', 'scheduled', 'published', 'completed', 'cancelled']

export default function ExamManager() {
  const { user } = useAuth()
  const { showSuccess, showError } = useToast()
  const [exams, setExams] = useState<Exam[]>([])
  const [subjects, setSubjects] = useState<Subject[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<Exam | null>(null)
  const [deleting, setDeleting] = useState<Exam | null>(null)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')
  const [form, setForm] = useState({
    subjectId: '', name: '', description: '', examDate: '', durationMinutes: '', status: 'draft' as ExamStatus,
  })

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [examRes, subjectRes] = await Promise.all([
        api.get('/api/academic/exams'),
        api.get('/api/academic/subjects'),
      ])
      setExams(getApiData<{ exams: Exam[] }>(examRes).exams ?? [])
      setSubjects(getApiData<{ subjects: Subject[] }>(subjectRes).subjects ?? [])
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Failed to load exams.')
      setError(msg)
      showError(msg)
    } finally {
      setLoading(false)
    }
  }, [showError])

  useEffect(() => { load() }, [load])

  const canEdit = (exam: Exam) => user?.role === 'institution_admin'
    || (exam.createdBy === user?.id && exam.status === 'draft')

  const openCreate = () => {
    setEditing(null)
    setForm({ subjectId: subjects[0]?.id ?? '', name: '', description: '', examDate: '', durationMinutes: '', status: 'draft' })
    setFormError('')
    setShowForm(true)
  }

  const openEdit = (exam: Exam) => {
    setEditing(exam)
    setForm({
      subjectId: exam.subjectId,
      name: exam.name,
      description: exam.description ?? '',
      examDate: exam.examDate ? toDateInputValue(new Date(exam.examDate)) : '',
      durationMinutes: exam.durationMinutes ? String(exam.durationMinutes) : '',
      status: exam.status,
    })
    setFormError('')
    setShowForm(true)
  }

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setFormError('')
    setBusy(true)
    try {
      const payload: Record<string, unknown> = editing ? {
        name: form.name.trim(),
        description: form.description.trim() || null,
        examDate: form.examDate ? dateInputToIso(form.examDate) : null,
        durationMinutes: form.durationMinutes ? Number(form.durationMinutes) : null,
        status: form.status,
      } : {
        subjectId: form.subjectId,
        name: form.name.trim(),
        description: form.description.trim() || null,
        examDate: form.examDate ? dateInputToIso(form.examDate) : null,
        durationMinutes: form.durationMinutes ? Number(form.durationMinutes) : null,
      }
      if (editing) {
        await api.patch(`/api/academic/exams/${editing.id}`, payload)
        showSuccess('Exam updated.')
      } else {
        await api.post('/api/academic/exams', payload)
        showSuccess('Exam created.')
      }
      setShowForm(false)
      await load()
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Failed to save exam.')
      setFormError(msg)
      showError(msg)
    } finally {
      setBusy(false)
    }
  }

  const confirmDelete = async () => {
    if (!deleting) return
    setBusy(true)
    try {
      await api.delete(`/api/academic/exams/${deleting.id}`)
      showSuccess('Exam deleted.')
      setDeleting(null)
      await load()
    } catch (err: any) {
      showError(getApiErrorMessage(err, 'Failed to delete exam.'))
    } finally {
      setBusy(false)
    }
  }

  const subjectName = (id: string) => subjects.find((item) => item.id === id)?.name ?? '—'
  const filtered = exams.filter((exam) =>
    `${exam.name} ${subjectName(exam.subjectId)}`.toLowerCase().includes(search.toLowerCase()))

  return (
    <div className="space-y-6">
      <PageHeader
        title="Exams"
        description="Create and manage exams before importing question papers."
        actions={
          <button type="button" onClick={openCreate} disabled={subjects.length === 0} className="btn-primary" title={subjects.length === 0 ? 'A subject is required first' : undefined}>
            <Plus size={17} /> Create Exam
          </button>
        }
      />

      <div className="card">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
          <SearchInput value={search} onChange={setSearch} placeholder="Search exams…" />
          <span className="text-xs text-slate-500">{filtered.length} of {exams.length} exams</span>
        </div>

        {loading ? <LoadingBlock label="Loading exams…" /> : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<CalendarDays size={36} />}
            title={search ? 'No matching exams' : 'No exams yet'}
            description={subjects.length === 0 ? 'Add a subject first, then create an exam.' : 'Create an exam to attach question papers and answer sheets.'}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-slate-200">
                <tr>
                  <th className="table-header">Exam</th>
                  <th className="table-header">Subject</th>
                  <th className="table-header">Date</th>
                  <th className="table-header">Duration</th>
                  <th className="table-header">Papers</th>
                  <th className="table-header">Status</th>
                  <th className="table-header text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((exam) => (
                  <tr key={exam.id} className="hover:bg-slate-50/60">
                    <td className="table-cell font-medium text-slate-900">{exam.name}</td>
                    <td className="table-cell">{subjectName(exam.subjectId)}</td>
                    <td className="table-cell">{formatDate(exam.examDate)}</td>
                    <td className="table-cell">{exam.durationMinutes ? `${exam.durationMinutes} min` : '—'}</td>
                    <td className="table-cell tabular-nums">{exam.paperCount}</td>
                    <td className="table-cell"><StatusBadge status={exam.status} /></td>
                    <td className="table-cell text-right whitespace-nowrap">
                      {canEdit(exam) && (
                        <>
                          <button type="button" onClick={() => openEdit(exam)} className="p-1.5 rounded text-slate-400 hover:text-primary-600 hover:bg-primary-50" aria-label={`Edit ${exam.name}`}>
                            <Pencil size={16} />
                          </button>
                          <button type="button" onClick={() => setDeleting(exam)} className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50" aria-label={`Delete ${exam.name}`}>
                            <Trash2 size={16} />
                          </button>
                        </>
                      )}
                      {!canEdit(exam) && <span className="text-xs text-slate-400">Read-only</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showForm && (
        <Modal title={editing ? 'Edit Exam' : 'Create Exam'} onClose={() => setShowForm(false)}>
          {formError && <div role="alert" className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">{formError}</div>}
          <form onSubmit={save} className="space-y-4">
            {!editing && (
              <div>
                <label htmlFor="exam-subject" className="label-field">Subject</label>
                <select id="exam-subject" className="input-field" value={form.subjectId} onChange={(e) => setForm((f) => ({ ...f, subjectId: e.target.value }))} required>
                  <option value="">Select subject</option>
                  {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
                </select>
              </div>
            )}
            <div>
              <label htmlFor="exam-name" className="label-field">Exam Name</label>
              <input id="exam-name" className="input-field" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} minLength={2} maxLength={160} required />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="exam-date" className="label-field">Exam Date (optional)</label>
                <input id="exam-date" type="date" className="input-field" value={form.examDate} onChange={(e) => setForm((f) => ({ ...f, examDate: e.target.value }))} />
              </div>
              <div>
                <label htmlFor="exam-duration" className="label-field">Duration in minutes (optional)</label>
                <input id="exam-duration" type="number" min={1} max={1440} className="input-field" value={form.durationMinutes} onChange={(e) => setForm((f) => ({ ...f, durationMinutes: e.target.value }))} />
              </div>
            </div>
            <div>
              <label htmlFor="exam-description" className="label-field">Description (optional)</label>
              <textarea id="exam-description" rows={2} className="input-field" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} maxLength={4000} />
            </div>
            {editing && (
              <div>
                <label htmlFor="exam-status" className="label-field">Status</label>
                <select id="exam-status" className="input-field" value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as ExamStatus }))}>
                  {EXAM_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
                </select>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowForm(false)} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={busy} className="btn-primary">
                {busy && <Loader2 size={16} className="animate-spin" />}
                {editing ? 'Save Changes' : 'Create Exam'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete Exam"
          message={`Delete "${deleting.name}"? Exams with question papers cannot be deleted.`}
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
