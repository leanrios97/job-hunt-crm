import { ALL } from '../shared/api'
import { useApplications } from '../modules/applications'
import { companies } from '../modules/companies'
import { contacts } from '../modules/contacts'
import type { LinkOptions } from '../modules/conversations'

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
