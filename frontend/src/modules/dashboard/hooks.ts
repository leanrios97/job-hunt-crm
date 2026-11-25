import { useQuery } from '@tanstack/react-query'
import { fetchDashboard } from './api'
import { dashboardKeys } from './keys'

export function useDashboard() {
  return useQuery({ queryKey: dashboardKeys.all, queryFn: fetchDashboard })
}
