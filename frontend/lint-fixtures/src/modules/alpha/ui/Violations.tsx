// Every import here breaks a boundary of module UI code (see ../../../../boundaries.test.ts).
import { useCatalog } from '../../catalogs/hooks'
import { STATUS_COLORS } from '../../catalogs/model/types'
import { useApplications } from '../../applications/hooks'
import { QuickAddCompany } from '../../companies/ui/QuickAddCompany'
import { useProspects } from '../../prospects/hooks'
import { routes } from '../../../app/router'
import { DashboardPage } from '../../../pages/DashboardPage'
import { http } from '../../../shared/api/client'
import { api, http as viaIndex } from '../../../shared/api'

export const load = () => fetch('/api/things/')
export const used = [useCatalog, STATUS_COLORS, useApplications, QuickAddCompany, useProspects, routes, DashboardPage, http, api, viaIndex]
