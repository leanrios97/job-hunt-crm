// Outside ui/, a module may call the HTTP client, but not reach into app/ or another module.
import { http } from '../../shared/api/client'
import { appSettingsKey } from '../settings/keys'
import { router } from '../../app/router'

export const used = [http, appSettingsKey, router]
