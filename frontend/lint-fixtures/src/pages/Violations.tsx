// Pages reach modules only through their public API and never call the HTTP client.
import { useCatalog } from '../modules/catalogs/hooks'
import { STATUS_COLORS } from '../modules/catalogs/model/types'
import { CatalogEditor } from '../modules/catalogs'
import { SettingsPage } from '../modules/settings/index'
import { http } from '../shared/api/client'
import { api } from '../shared/api'

export const load = () => fetch('/api/things/')
export const used = [useCatalog, STATUS_COLORS, CatalogEditor, SettingsPage, http, api]
