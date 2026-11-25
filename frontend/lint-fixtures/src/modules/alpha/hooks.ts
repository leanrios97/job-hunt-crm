// Outside api.ts and ui/, a module reaches neither the HTTP client, app/, pages/ nor another module's internals.
import { http } from '../../shared/api/client'
import { api } from '../../shared/api'
import { appSettingsKey } from '../settings/keys'
import { router } from '../../app/router'
import { DashboardPage } from '../../pages/DashboardPage'

export const used = [http, api, appSettingsKey, router, DashboardPage]
