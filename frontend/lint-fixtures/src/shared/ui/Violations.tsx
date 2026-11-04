// shared/ui is domain-free and does not call the HTTP client.
import { http } from '../api/client'
import { statusTone } from '../../modules/catalogs'

export const used = [http, statusTone]
