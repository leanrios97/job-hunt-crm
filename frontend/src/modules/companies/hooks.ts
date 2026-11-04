import { resource } from '../../shared/api'
import { mutationMeta } from '../../shared/feedback'
import { companyKeys } from './keys'
import type { Company } from './model/types'

/**
 * Company reads and writes. Writes still refresh every query (no registry source yet): the
 * company name shows on applications, contacts, prospects and conversations.
 */
export const companies = resource<Company>('/companies', companyKeys.all[0], {
  meta: {
    save: mutationMeta('toasts.companySaved', { inlineFieldErrors: true }),
    delete: mutationMeta('toasts.companyDeleted'),
  },
})
