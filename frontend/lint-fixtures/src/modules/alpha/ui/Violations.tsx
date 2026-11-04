// Every import here breaks a boundary of module UI code (see ../../../../boundaries.test.ts).
import { useCatalog } from '../../catalogs/hooks'
import { STATUS_COLORS } from '../../catalogs/model/types'
import { routes } from '../../../app/router'
import { http } from '../../../shared/api/client'

export const used = [useCatalog, STATUS_COLORS, routes, http]
