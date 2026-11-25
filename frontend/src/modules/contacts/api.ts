import { http, type Id } from '../../shared/api'
import type { ContactActivity } from './model/types'

export function fetchContactActivity(id: Id) {
  return http.get<ContactActivity>(`/contacts/${id}/activity/`)
}
