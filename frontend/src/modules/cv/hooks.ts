import { useQuery } from '@tanstack/react-query'
import { resource, type Id } from '../../shared/api'
import { mutationMeta } from '../../shared/feedback'
import { fetchRenderedCv } from './api'
import { cvKeys } from './keys'
import type { CvVariant } from './model/types'

export const cvVariants = resource<CvVariant>('/cv-variants', cvKeys.all[0], {
  meta: {
    save: mutationMeta('toasts.cvVariantSaved', { inlineFieldErrors: true }),
    delete: mutationMeta('toasts.cvVariantDeleted'),
  },
})

export function useRenderedCv(id: Id | undefined) {
  return useQuery({
    queryKey: cvKeys.scope('render', id),
    queryFn: () => fetchRenderedCv(id as Id),
    enabled: id !== undefined,
  })
}
