import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { settingsApi } from './api'
import type { AppSettings } from './model/types'

export const appSettingsKey = ['app-settings'] as const

/** The stale threshold drives is_stale on applications, the dashboard and the bell. */
const STALE_DEPENDENTS: QueryKey[] = [['applications'], ['dashboard'], ['notifications']]

export function useAppSettings() {
  return useQuery({ queryKey: appSettingsKey, queryFn: settingsApi.get })
}

export function useSaveAppSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: settingsApi.save,
    onSuccess: (saved) => {
      qc.setQueryData<AppSettings>(appSettingsKey, saved)
      return Promise.all(STALE_DEPENDENTS.map((queryKey) => qc.invalidateQueries({ queryKey })))
    },
    meta: { successMessage: 'toasts.settingsSaved', inlineFieldErrors: true },
  })
}
