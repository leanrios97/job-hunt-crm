import i18n from 'i18next'
import { describe, expect, it } from 'vitest'
import { translate } from './i18n'
import { contentModule } from './index'

describe('contentModule descriptor', () => {
  it('identifies the module and its Spanish title', () => {
    expect(contentModule.id).toBe('content')
    expect(contentModule.title).toBe('Contenido')
  })

  it('declares relative routes (the router chooses the prefix) with one index', () => {
    for (const route of contentModule.routes) expect(route.path.startsWith('/')).toBe(false)
    expect(contentModule.routes.filter((r) => r.index)).toHaveLength(1)
    expect(contentModule.routes.map((r) => r.path)).toEqual(['', 'projects', 'projects/:projectId', 'pieces/:pieceId'])
  })

  it('lazy-loads a component for every route', async () => {
    for (const route of contentModule.routes) expect(typeof (await route.load())).toBe('function')
  })

  it('has a navigation tab per top-level page, in Spanish', () => {
    expect(contentModule.tabs).toEqual([
      { path: '', title: 'Resumen', end: true },
      { path: 'projects', title: 'Proyectos' },
    ])
  })

  it('registers its texts in a namespace of its own, for Spanish and English sessions', () => {
    expect(contentModule.i18n.resources.es.overview.title).toBe('Resumen de contenido')
    contentModule.i18n.register(i18n)
    expect(translate('overview.title', { lng: 'es' })).toBe('Resumen de contenido')
    expect(translate('overview.title', { lng: 'en' })).toBe('Resumen de contenido')
    // The app's own texts are untouched.
    expect(i18n.t('common.appName', { lng: 'es' })).toBe('Job Hunt CRM')
  })
})
