import { http } from '../../shared/api'
import type { Dashboard } from './model/types'

export const fetchDashboard = () => http.get<Dashboard>('/dashboard/')

/** Only the per-status counts: light enough for the app shell to read on every page. */
export const fetchStatusCounts = () => http.get<Pick<Dashboard, 'status_counts'>>('/dashboard/counts/')
