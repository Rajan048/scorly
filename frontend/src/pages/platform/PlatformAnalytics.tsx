import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api, getApiData, getApiErrorMessage } from '../../services/api'
import { useToast } from '../../context/ToastContext'
import type { Institution } from '../../lib/types'
import { PageHeader } from '../../components/ui'
import AnalyticsView from '../../components/analytics/AnalyticsView'

export default function PlatformAnalytics() {
  const [searchParams, setSearchParams] = useSearchParams()
  const selectedId = searchParams.get('institutionId') || ''
  const { showError } = useToast()
  const [institutions, setInstitutions] = useState<Institution[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api.get('/api/platform/institutions', { params: { page: 1, pageSize: 100 } })
      .then((response) => setInstitutions(getApiData<{ institutions: Institution[] }>(response).institutions ?? []))
      .catch((err: any) => showError(getApiErrorMessage(err, 'Failed to load institutions.')))
      .finally(() => setLoading(false))
  }, [showError])

  return (
    <div className="space-y-6">
      <PageHeader title="Institution Analytics" description="Select an institution to inspect its processing and evaluation statistics" />
      <div className="card max-w-md">
        <label htmlFor="platform-analytics-institution" className="label-field">Institution</label>
        <select
          id="platform-analytics-institution"
          className="input-field"
          value={selectedId}
          disabled={loading}
          onChange={(event) => setSearchParams(event.target.value ? { institutionId: event.target.value } : {})}
        >
          <option value="">{loading ? 'Loading institutions…' : 'Select an institution'}</option>
          {institutions.map((inst) => (
            <option key={inst.id} value={inst.id}>{inst.name}</option>
          ))}
        </select>
      </div>
      {selectedId ? (
        <AnalyticsView key={selectedId} scope="platform" institutionId={selectedId} />
      ) : (
        <div className="card text-center py-12 text-sm text-slate-500">
          Choose an institution above to load real analytics.
        </div>
      )}
    </div>
  )
}
