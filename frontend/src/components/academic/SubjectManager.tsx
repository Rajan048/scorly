import { useCallback, useEffect, useState } from 'react'
import { api, getApiData, getApiErrorMessage } from '../../services/api'
import { useToast } from '../../context/ToastContext'
import { BookOpen, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import type { Subject } from '../../lib/types'
import { ConfirmDialog, EmptyState, ErrorState, LoadingBlock, Modal, PageHeader, SearchInput } from '../ui'

export default function SubjectManager({ canManage }: { canManage: boolean }) {
  const { showSuccess, showError } = useToast()
  const [subjects, setSubjects] = useState<Subject[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<Subject | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [deleting, setDeleting] = useState<Subject | null>(null)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')
  const [form, setForm] = useState({ name: '', code: '', description: '' })

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await api.get('/api/academic/subjects')
      setSubjects(getApiData<{ subjects: Subject[] }>(response).subjects ?? [])
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Failed to load subjects.')
      setError(msg)
      showError(msg)
    } finally {
      setLoading(false)
    }
  }, [showError])

  useEffect(() => { load() }, [load])

  const openCreate = () => {
    setEditing(null)
    setForm({ name: '', code: '', description: '' })
    setFormError('')
    setShowForm(true)
  }

  const openEdit = (subject: Subject) => {
    setEditing(subject)
    setForm({ name: subject.name, code: subject.code ?? '', description: subject.description ?? '' })
    setFormError('')
    setShowForm(true)
  }

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setFormError('')
    setBusy(true)
    try {
      const payload = {
        name: form.name.trim(),
        code: form.code.trim() || null,
        description: form.description.trim() || null,
      }
      if (editing) {
        await api.patch(`/api/academic/subjects/${editing.id}`, payload)
        showSuccess('Subject updated.')
      } else {
        await api.post('/api/academic/subjects', payload)
        showSuccess('Subject created.')
      }
      setShowForm(false)
      await load()
    } catch (err: any) {
      const msg = getApiErrorMessage(err, 'Failed to save subject.')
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
      await api.delete(`/api/academic/subjects/${deleting.id}`)
      showSuccess('Subject deleted.')
      setDeleting(null)
      await load()
    } catch (err: any) {
      showError(getApiErrorMessage(err, 'Failed to delete subject.'))
    } finally {
      setBusy(false)
    }
  }

  const filtered = subjects.filter((subject) =>
    `${subject.name} ${subject.code ?? ''}`.toLowerCase().includes(search.toLowerCase()))

  return (
    <div className="space-y-6">
      <PageHeader
        title="Subjects"
        description={canManage ? 'Manage subjects for your institution.' : 'Subjects available in your institution.'}
        actions={canManage ? <button type="button" onClick={openCreate} className="btn-primary"><Plus size={17} /> Add Subject</button> : undefined}
      />

      <div className="card">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
          <SearchInput value={search} onChange={setSearch} placeholder="Search subjects…" />
          <span className="text-xs text-slate-500">{filtered.length} of {subjects.length} subjects</span>
        </div>

        {loading ? <LoadingBlock label="Loading subjects…" /> : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<BookOpen size={36} />}
            title={search ? 'No matching subjects' : 'No subjects yet'}
            description={canManage ? 'Create a subject to organize exams and question papers.' : 'Ask your institution administrator to add subjects.'}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-slate-200">
                <tr>
                  <th className="table-header">Name</th>
                  <th className="table-header">Code</th>
                  <th className="table-header">Description</th>
                  {canManage && <th className="table-header text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((subject) => (
                  <tr key={subject.id} className="hover:bg-slate-50/60">
                    <td className="table-cell font-medium text-slate-900">{subject.name}</td>
                    <td className="table-cell">{subject.code || '—'}</td>
                    <td className="table-cell text-slate-500 max-w-md truncate">{subject.description || '—'}</td>
                    {canManage && (
                      <td className="table-cell text-right whitespace-nowrap">
                        <button type="button" onClick={() => openEdit(subject)} className="p-1.5 rounded text-slate-400 hover:text-primary-600 hover:bg-primary-50" title="Edit subject" aria-label={`Edit ${subject.name}`}>
                          <Pencil size={16} />
                        </button>
                        <button type="button" onClick={() => setDeleting(subject)} className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50" title="Delete subject" aria-label={`Delete ${subject.name}`}>
                          <Trash2 size={16} />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showForm && (
        <Modal title={editing ? 'Edit Subject' : 'Add Subject'} onClose={() => setShowForm(false)}>
          {formError && <div role="alert" className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">{formError}</div>}
          <form onSubmit={save} className="space-y-4">
            <div>
              <label htmlFor="subject-name" className="label-field">Subject Name</label>
              <input id="subject-name" className="input-field" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} minLength={2} maxLength={120} required />
            </div>
            <div>
              <label htmlFor="subject-code" className="label-field">Code (optional)</label>
              <input id="subject-code" className="input-field" value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))} maxLength={32} />
            </div>
            <div>
              <label htmlFor="subject-description" className="label-field">Description (optional)</label>
              <textarea id="subject-description" rows={3} className="input-field" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} maxLength={2000} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowForm(false)} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={busy} className="btn-primary">
                {busy && <Loader2 size={16} className="animate-spin" />}
                {editing ? 'Save Changes' : 'Create Subject'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete Subject"
          message={`Delete "${deleting.name}"? This is only allowed when no exams or question papers reference it.`}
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
