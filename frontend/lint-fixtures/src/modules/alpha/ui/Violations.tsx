// Every import here breaks a boundary of module UI code (see ../../../../boundaries.test.ts).
import { useCatalog } from '../../catalogs/hooks'
import { STATUS_COLORS } from '../../catalogs/model/types'
import { useApplications } from '../../applications/hooks'
import { QuickAddCompany } from '../../companies/ui/QuickAddCompany'
import { useProspects } from '../../prospects/hooks'
import { routes } from '../../../app/router'
import { http } from '../../../shared/api/client'
import { contacts } from '../../../api/hooks'
import { ContactsPicker } from '../../../features/contacts/ContactsPicker'
import { Modal } from '../../../components/Modal'
import { DashboardPage } from '../../../pages/DashboardPage'

export const used = [useCatalog, STATUS_COLORS, useApplications, QuickAddCompany, useProspects, routes, http, contacts, ContactsPicker, Modal, DashboardPage]
