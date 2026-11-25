// Public API of the content module: planning, producing and measuring social media content.
// Side effect: registers what content reads derive from (see keys.ts).
import './keys'
import type { ComponentType } from 'react'
import { CONTENT_NS, contentResources, registerContentI18n } from './i18n'
import { CONTENT_BASE } from './paths'

/** A lazily loaded page. The router calls the loader; the entry chunk never holds the pages. */
export interface ContentRoute {
  /** Relative to the mount point (`CONTENT_BASE`); empty for the index route. */
  path: string
  index?: boolean
  load: () => Promise<ComponentType>
}

/** One tab of the module's navigation entry. */
export interface ContentTab {
  /** Relative path; empty for the module's own root. */
  path: string
  /** Spanish label. */
  title: string
  end?: boolean
}

export const contentModule = {
  id: 'content',
  title: 'Contenido',
  /** Prefix the module's own links assume; mount the routes here. */
  basePath: CONTENT_BASE,
  tabs: [
    { path: '', title: 'Resumen', end: true },
    { path: 'projects', title: 'Proyectos' },
  ] satisfies ContentTab[],
  routes: [
    { index: true, path: '', load: () => import('./ui/OverviewPage').then((m) => m.OverviewPage) },
    { path: 'projects', load: () => import('./ui/ProjectsPage').then((m) => m.ProjectsPage) },
    { path: 'projects/:projectId', load: () => import('./ui/ProjectDetailPage').then((m) => m.ProjectDetailPage) },
    { path: 'pieces/:pieceId', load: () => import('./ui/PieceDetailPage').then((m) => m.PieceDetailPage) },
  ] satisfies ContentRoute[],
  i18n: { ns: CONTENT_NS, resources: contentResources, register: registerContentI18n },
}

export type ContentModule = typeof contentModule

// What the app's notification bell needs to show the content rows (the one UI coupling).
export {
  contentNotificationMessage,
  contentNotificationTarget,
  isContentNotification,
} from './model/notifications'
