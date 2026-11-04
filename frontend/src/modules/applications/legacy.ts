/**
 * The only door from this module to legacy code (src/api, src/features, src/pages,
 * src/components): lint bans those imports everywhere else in modules/. Each line is debt
 * that goes away when its area becomes a module.
 *
 * Debt:
 * - contacts (resource and Contact type): until contacts is a module.
 * - cvVariants: until CV variants is a module.
 * - ContactsPicker (features/contacts): until contacts is a module.
 * - LinkedConversations (features/conversations): until conversations is a module.
 */
export { contacts, cvVariants } from '../../api/hooks'
export type { Contact } from '../../api/types'
export { ContactsPicker } from '../../features/contacts/ContactsPicker'
export { LinkedConversations } from '../../features/conversations/LinkedConversations'
