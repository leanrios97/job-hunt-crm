// Temporary shim: the HTTP client lives in shared/api. Import from there in new code.
export { ApiError, api, http } from '../shared/api/client'
export { fieldErrors } from '../shared/api/fieldErrors'
