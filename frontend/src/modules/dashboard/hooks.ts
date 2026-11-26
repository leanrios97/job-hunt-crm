import { useQuery } from '@tanstack/react-query'
import { fetchDashboard, fetchStatusCounts } from './api'
import { dashboardKeys, statusCountKeys } from './keys'

export function useDashboard() {
  return useQuery({ queryKey: dashboardKeys.all, queryFn: fetchDashboard })
}

/** Applications per status (`/api/dashboard/counts/`), for the stage strip on every page. */
export function useStatusCounts() {
  return useQuery({ queryKey: statusCountKeys.all, queryFn: fetchStatusCounts })
}
