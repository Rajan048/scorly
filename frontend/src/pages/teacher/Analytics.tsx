import AnalyticsView from '../../components/analytics/AnalyticsView'
import { PageHeader } from '../../components/ui'

export default function Analytics() {
  return (
    <div className="space-y-6">
      <PageHeader title="My Analytics" description="Real processing, evaluation, and marks statistics for your work" />
      <AnalyticsView scope="teacher" />
    </div>
  )
}
