import { http, type Id } from '../../shared/api'
import type { RenderedCv } from './model/types'

export const fetchRenderedCv = (id: Id) => http.get<RenderedCv>(`/cv-variants/${id}/render/`)
