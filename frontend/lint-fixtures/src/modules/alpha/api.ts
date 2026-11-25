// api.ts is the one place of a module that may call the HTTP client; the other rules still hold.
import { http } from '../../shared/api/client'
import { api } from '../../shared/api'
import { appSettingsKey } from '../settings/keys'
import { router } from '../../app/router'
import { DashboardPage } from '../../pages/DashboardPage'

export const used = [http, api, appSettingsKey, router, DashboardPage]
