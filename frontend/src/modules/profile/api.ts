import { http, type Id } from '../../shared/api'
import type { Profile, ProfileBasics } from './model/types'
import type { ProfileSection } from './keys'

export const fetchProfile = () => http.get<Profile>('/profile/')

export const saveProfileBasics = (data: ProfileBasics) => http.put<Profile>('/profile/', data)

/**
 * POST /api/profile/<section>/reorder/ with every id of the section in its new sequence;
 * the backend sets each entry's `order` to its position in one transaction (400 when an id
 * is unknown, missing or repeated).
 */
export function reorderSection(section: ProfileSection, ids: Id[]) {
  return http.post<unknown[]>(`/profile/${section}/reorder/`, { ids })
}
