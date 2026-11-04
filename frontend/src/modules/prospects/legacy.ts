/**
 * The only door from this module to legacy code (src/api, src/features, src/pages,
 * src/components): lint bans those imports everywhere else in modules/. Each line is debt
 * that goes away when its area becomes a module.
 *
 * Debt:
 * - contacts (resource and Contact type): the form's contact options, until contacts is a module.
 * - NewContactDialog and PickerContact (features/contacts): the contact field creates contacts
 *   in place, until contacts is a module.
 */
export { contacts } from '../../api/hooks'
export type { Contact } from '../../api/types'
export { NewContactDialog } from '../../features/contacts/NewContactDialog'
export type { PickerContact } from '../../features/contacts/ContactsPicker'
