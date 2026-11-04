// legacy.ts is the one file of a module that may import legacy code; the other rules still hold.
export { contacts } from '../../api/hooks'
export type { Contact } from '../../api/types'
export { ContactsPicker } from '../../features/contacts/ContactsPicker'
export { Modal } from '../../components/Modal'
export { DashboardPage } from '../../pages/DashboardPage'
export { useCatalog } from '../catalogs/hooks'
export { router } from '../../app/router'
