import type { Contact } from './types'

/** The new-prospect form, prefilled with the contact and their company (read by ProspectFormPage). */
export function newProspectPath(contact: Pick<Contact, 'id' | 'company'>): string {
  const query = new URLSearchParams()
  if (contact.company) query.set('company', String(contact.company))
  query.set('contact', String(contact.id))
  return `/prospects/new?${query}`
}
