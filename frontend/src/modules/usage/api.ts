import { http } from '../../shared/api'
import { buildQuery } from '../../shared/lib'
import type { ModelPrice, NewPrice, PriceTable, RefreshResult, UsageSummary } from './model/types'

/** HTTP adapter for `/api/usage/`. */
export const usageApi = {
  summary: (params: Record<string, string>) => http.get<UsageSummary>(`/usage/summary/${buildQuery(params)}`),
  prices: () => http.get<PriceTable>('/usage/prices/'),
  addPrice: (price: NewPrice) => http.post<ModelPrice>('/usage/prices/', price),
  refreshPrices: () => http.post<RefreshResult>('/usage/prices/refresh/', {}),
}
