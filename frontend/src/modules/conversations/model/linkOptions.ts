import type { Choice } from '../../catalogs'
import type { LinkField } from './constants'

export interface LinkOptions {
  /** Options for the application, company and contact selects. */
  choices: Record<LinkField, Choice[]>
  /** Company id (as a select value) of each application, by application id. */
  companyOfApplication: Record<string, string>
}
