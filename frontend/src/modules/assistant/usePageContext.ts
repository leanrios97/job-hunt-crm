import { useTranslation } from 'react-i18next'
import { matchPath, useLocation } from 'react-router'
import { isLanguage, type Language } from '../../shared/i18n'

export type EntityType =
  | 'application'
  | 'prospect'
  | 'company'
  | 'contact'
  | 'cv_variant'
  | 'content_project'
  | 'content_piece'

export interface PageContext {
  route: string
  entity: { type: EntityType; id: number } | null
  language: Language
}

// Detail (and edit) routes from router.tsx whose record the assistant can act on.
const ENTITY_ROUTES: [string, EntityType][] = [
  ['/applications/:id/*', 'application'],
  ['/prospects/:id/*', 'prospect'],
  ['/companies/:id/*', 'company'],
  ['/contacts/:id/*', 'contact'],
  ['/cv-variants/:id/*', 'cv_variant'],
  ['/content/projects/:id/*', 'content_project'],
  ['/content/pieces/:id/*', 'content_piece'],
]

export function entityFor(pathname: string): PageContext['entity'] {
  for (const [pattern, type] of ENTITY_ROUTES) {
    const id = matchPath(pattern, pathname)?.params.id
    // "new" and other non-numeric segments are not records.
    if (id && /^\d+$/.test(id)) return { type, id: Number(id) }
  }
  return null
}

/** What the user is looking at, sent with every assistant message. */
export function usePageContext(): PageContext {
  const { pathname } = useLocation()
  const { i18n } = useTranslation()
  const base = (i18n.resolvedLanguage ?? i18n.language).slice(0, 2)
  return { route: pathname, entity: entityFor(pathname), language: isLanguage(base) ? base : 'en' }
}
