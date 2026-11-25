import { useQuery } from '@tanstack/react-query'
import { resource, type Id } from '../../shared/api'
import { mutationMeta } from '../../shared/feedback'
import { fetchContactActivity } from './api'
import { contactKeys } from './keys'
import type { Contact } from './model/types'

export const contacts = resource<Contact>('/contacts', contactKeys.all[0], {
  meta: {
    save: mutationMeta('toasts.contactSaved', { inlineFieldErrors: true }),
    delete: mutationMeta('toasts.contactDeleted'),
  },
})

export function useContactActivity(id: Id | undefined) {
  return useQuery({
    queryKey: contactKeys.scope('activity', id),
    queryFn: () => fetchContactActivity(id as Id),
    enabled: id !== undefined,
  })
}
