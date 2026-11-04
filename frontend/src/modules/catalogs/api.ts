import { http, type Id } from '../../shared/api'
import type { Choices } from './model/choices'
import type { AnyCatalogItem, CatalogKind } from './model/types'

/** HTTP adapter for one option catalog (`/api/settings/<kind>/`). */
export function catalogApi(kind: CatalogKind) {
  const path = `/settings/${kind}`
  return {
    list: () => http.get<AnyCatalogItem[]>(`${path}/`),
    create: (data: Partial<AnyCatalogItem>) => http.post<AnyCatalogItem>(`${path}/`, data),
    update: (id: Id, data: Partial<AnyCatalogItem>) => http.patch<AnyCatalogItem>(`${path}/${id}/`, data),
    remove: (id: Id) => http.delete(`${path}/${id}/`),
    /** Sends every id once, in the new order. */
    reorder: (ids: Id[]) => http.post<AnyCatalogItem[]>(`${path}/reorder/`, { ids }),
  }
}

/** Every catalog at once, as options (`/api/choices/`). */
export const choicesApi = {
  get: () => http.get<Choices>('/choices/'),
}
