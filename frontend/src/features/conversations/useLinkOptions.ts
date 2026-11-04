import { ALL, companies, contacts } from '../../api/hooks'
import { useApplications } from '../../modules/applications'
import type { Choice } from '../../modules/catalogs'
import type { LinkField } from './constants'

export interface LinkOptions {
  /** Options for the application, company and contact selects. */
  choices: Record<LinkField, Choice[]>
  /** Company id (as a select value) of each application, by application id. */
  companyOfApplication: Record<string, string>
}

/** Link options from the application, company and contact list endpoints. */
export function useLinkOptions(): LinkOptions {
  const { data: applicationList } = useApplications(ALL)
  const { data: companyList } = companies.useList(ALL)
  const { data: contactList } = contacts.useList(ALL)
  const applicationRows = applicationList?.results ?? []
  return {
    choices: {
      application: applicationRows.map((a) => ({ value: String(a.id), label: `${a.position_title} @ ${a.company_name}` })),
      company: (companyList?.results ?? []).map((c) => ({ value: String(c.id), label: c.name })),
      contact: (contactList?.results ?? []).map((c) => ({ value: String(c.id), label: c.full_name })),
    },
    companyOfApplication: Object.fromEntries(applicationRows.map((a) => [String(a.id), String(a.company)])),
  }
}
