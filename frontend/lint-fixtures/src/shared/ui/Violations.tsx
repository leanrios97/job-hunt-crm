// shared/ui is domain-free and does not call the HTTP client.
import { http } from '../api/client'
import { api, http as viaIndex } from '../api'
import { statusTone } from '../../modules/catalogs'

export const used = [http, api, viaIndex, statusTone]
