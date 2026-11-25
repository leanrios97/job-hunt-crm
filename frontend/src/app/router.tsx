import { createBrowserRouter, type RouteObject } from 'react-router'
import { Layout, LayoutFallback } from './layout/Layout'
import { Loading } from '../shared/ui'
import { RouteError } from './RouteError'
import { contentModule } from '../modules/content'
import { opportunityPages } from '../modules/opportunities'
import { prospectPages } from '../modules/prospects'

// Pages are code-split per route: each `lazy` import becomes its own chunk, so
// page-only dependencies (e.g. @dnd-kit for the board) stay out of the entry bundle.
// The Layout stays eager so the navbar renders immediately.

export const routes: RouteObject[] = [
  // The print view renders outside the app chrome so only the CV reaches the PDF.
  {
    path: '/cv/:id/print',
    errorElement: <RouteError />,
    HydrateFallback: Loading,
    lazy: () => import('../modules/cv').then((m) => ({ Component: m.CvPrintPage })),
  },
  {
    path: '/',
    element: <Layout />,
    // Last resort when the Layout itself fails: a friendly page instead of a blank one.
    errorElement: <RouteError />,
    // Shown on first load while the matched page chunk is fetched.
    HydrateFallback: LayoutFallback,
    children: [
      {
        // Pathless: a page's render or chunk-load error renders inside the Layout, so the
        // sidebar stays usable; the parent's errorElement only catches a failing Layout.
        errorElement: <RouteError />,
        children: [
          { index: true, lazy: () => import('../modules/dashboard').then((m) => ({ Component: m.DashboardPage })) },
          { path: 'metrics', lazy: () => import('../modules/metrics').then((m) => ({ Component: m.MetricsPage })) },
          { path: 'applications', lazy: () => import('../modules/applications').then((m) => ({ Component: m.ApplicationsPage })) },
          { path: 'applications/new', lazy: () => import('../modules/applications').then((m) => ({ Component: m.ApplicationFormPage })) },
          { path: 'applications/:id', lazy: () => import('../modules/applications').then((m) => ({ Component: m.ApplicationDetailPage })) },
          { path: 'applications/:id/edit', lazy: () => import('../modules/applications').then((m) => ({ Component: m.ApplicationFormPage })) },
          { path: 'prospects', lazy: () => prospectPages.list().then((Component) => ({ Component })) },
          { path: 'prospects/new', lazy: () => prospectPages.form().then((Component) => ({ Component })) },
          { path: 'prospects/:id', lazy: () => prospectPages.detail().then((Component) => ({ Component })) },
          { path: 'prospects/:id/edit', lazy: () => prospectPages.form().then((Component) => ({ Component })) },
          { path: 'opportunities', lazy: () => opportunityPages.inbox().then((Component) => ({ Component })) },
          { path: 'opportunities/dismissals', lazy: () => opportunityPages.dismissals().then((Component) => ({ Component })) },
          { path: 'companies', lazy: () => import('../modules/companies').then((m) => ({ Component: m.CompaniesPage })) },
          { path: 'companies/:id', lazy: () => import('../pages/CompanyDetailPage').then((m) => ({ Component: m.CompanyDetailPage })) },
          { path: 'contacts', lazy: () => import('../modules/contacts').then((m) => ({ Component: m.ContactsPage })) },
          { path: 'contacts/:id', lazy: () => import('../pages/ContactDetailPage').then((m) => ({ Component: m.ContactDetailPage })) },
          { path: 'conversations', lazy: () => import('../pages/ConversationsPage').then((m) => ({ Component: m.ConversationsPage })) },
          { path: 'usage', lazy: () => import('../modules/usage').then((m) => ({ Component: m.UsagePage })) },
          { path: 'profile', lazy: () => import('../modules/profile').then((m) => ({ Component: m.ProfilePage })) },
          { path: 'profile/interview', lazy: () => import('../modules/interview').then((m) => ({ Component: m.InterviewPage })) },
          { path: 'profile/interview/:sessionId', lazy: () => import('../modules/interview').then((m) => ({ Component: m.InterviewPage })) },
          { path: 'cv-variants', lazy: () => import('../modules/cv').then((m) => ({ Component: m.CvVariantsPage })) },
          { path: 'cv-variants/new', lazy: () => import('../pages/CvVariantEditorPage').then((m) => ({ Component: m.CvVariantEditorPage })) },
          { path: 'cv-variants/:id', lazy: () => import('../pages/CvVariantEditorPage').then((m) => ({ Component: m.CvVariantEditorPage })) },
          { path: 'settings', lazy: () => import('../modules/settings').then((m) => ({ Component: m.SettingsPage })) },
          // The module hardcodes its own /content links, so its routes mount under that prefix.
          {
            path: contentModule.basePath.replace(/^\//, ''),
            children: contentModule.routes.map(({ load, ...route }): RouteObject =>
              route.index
                ? { index: true, lazy: () => load().then((Component) => ({ Component })) }
                : { path: route.path, lazy: () => load().then((Component) => ({ Component })) },
            ),
          },
          { path: '*', lazy: () => import('../pages/NotFoundPage').then((m) => ({ Component: m.NotFoundPage })) },
        ],
      },
    ],
  },
]

export const router = createBrowserRouter(routes)
