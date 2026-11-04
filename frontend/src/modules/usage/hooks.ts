import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { invalidateFor } from '../../shared/api'
import { mutationMeta } from '../../shared/feedback'
import { usageApi } from './api'
import { usageKeys } from './keys'
import type { NewPrice } from './model/types'

/** The usage report; disabled while `params` is null (an incomplete custom range). */
export function useUsageSummary(params: Record<string, string> | null) {
  return useQuery({
    queryKey: usageKeys.summary(params ?? {}),
    queryFn: () => usageApi.summary(params ?? {}),
    enabled: params !== null,
    // Switching periods keeps the previous numbers on screen instead of flashing skeletons.
    placeholderData: keepPreviousData,
    // Spend also comes from other tabs (and turns aborted mid-reply that record late), so
    // coming back to the window always asks again; the report is one cheap aggregate.
    refetchOnWindowFocus: 'always',
  })
}

export function usePrices() {
  return useQuery({ queryKey: usageKeys.prices(), queryFn: usageApi.prices })
}

/** Updates prices from Anthropic's page. The caller toasts what changed. */
export function useRefreshPrices() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: usageApi.refreshPrices,
    onSuccess: () => invalidateFor(qc, 'usage:prices'),
    meta: mutationMeta(undefined, { errorMessage: 'usage.prices.refreshFailed' }),
  })
}

/** Adds a price version by hand. Field errors are shown in the dialog. */
export function useAddPrice() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (price: NewPrice) => usageApi.addPrice(price),
    onSuccess: () => invalidateFor(qc, 'usage:prices'),
    meta: mutationMeta('toasts.priceAdded', { inlineFieldErrors: true }),
  })
}
