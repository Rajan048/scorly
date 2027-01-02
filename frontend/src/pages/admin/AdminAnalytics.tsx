import AnalyticsView from '../../components/analytics/AnalyticsView'
import { PageHeader } from '../../components/ui'

export default function AdminAnalytics() {
  return (
    <div className="space-y-6">
      <PageHeader title="Institution Analytics" description="Real academic, processing, evaluation, and marks statistics for your institution" />
      <AnalyticsView scope="institution" />
    </div>
  )
}
