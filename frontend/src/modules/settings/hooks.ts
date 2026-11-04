import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { invalidateFor } from '../../shared/api'
import { mutationMeta } from '../../shared/feedback'
import { settingsApi } from './api'
import { appSettingsKey } from './keys'
import type { AppSettings } from './model/types'

export function useAppSettings() {
  return useQuery({ queryKey: appSettingsKey, queryFn: settingsApi.get })
}

export function useSaveAppSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: settingsApi.save,
    onSuccess: (saved) => {
      qc.setQueryData<AppSettings>(appSettingsKey, saved)
      return invalidateFor(qc, 'settings:staleDays')
    },
    meta: mutationMeta('toasts.settingsSaved', { inlineFieldErrors: true }),
  })
}
