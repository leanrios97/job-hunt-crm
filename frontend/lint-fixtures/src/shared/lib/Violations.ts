// shared/ is domain-free.
import { CatalogEditor } from '../../modules/catalogs'
import { routes } from '../../app/router'
import { DashboardPage } from '../../pages/DashboardPage'
import { applications } from '../../api/hooks'
import i18n from '../../i18n'

export const used = [CatalogEditor, routes, DashboardPage, applications, i18n]
