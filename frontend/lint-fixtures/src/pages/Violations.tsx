// Legacy code reaches modules only through their public API.
import { useCatalog } from '../modules/catalogs/hooks'
import { STATUS_COLORS } from '../modules/catalogs/model/types'
import { CatalogEditor } from '../modules/catalogs'
import { SettingsPage } from '../modules/settings/index'

export const used = [useCatalog, STATUS_COLORS, CatalogEditor, SettingsPage]
