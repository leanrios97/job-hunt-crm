import { http } from '../../shared/api'
import type { AppSettings } from './model/types'

/** HTTP adapter for the app-wide settings. */
export const settingsApi = {
  get: () => http.get<AppSettings>('/settings/'),
  save: (data: AppSettings) => http.patch<AppSettings>('/settings/', data),
}
