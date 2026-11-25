import { http } from '../../shared/api'
import type { Dashboard } from './model/types'

export const fetchDashboard = () => http.get<Dashboard>('/dashboard/')
