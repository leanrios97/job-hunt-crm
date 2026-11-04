// Outside ui/, a module may call the HTTP client, but not reach into app/, another module or legacy code.
import { http } from '../../shared/api/client'
import { appSettingsKey } from '../settings/keys'
import { router } from '../../app/router'
import type { Contact } from '../../api/types'

export type Used = Contact
export const used = [http, appSettingsKey, router]
